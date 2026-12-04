import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, notFound } from '../../common/errors/app.exception';
import {
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import {
  DocumentLocale,
  type DocumentTemplate,
  FileSource,
  type Prisma,
  type PrintJob,
  PrintJobStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FileStorageService } from '../files/file-storage.service';
import {
  CreateDocumentTemplateDto,
  CreatePrintJobDto,
  DocumentTemplateQueryDto,
  DocumentTemplateResponseDto,
  PrintJobQueryDto,
  PrintJobResponseDto,
  RenderDocumentDto,
  RenderedDocumentQueryDto,
  RenderedDocumentResponseDto,
  UpdatePrintJobStatusDto,
} from './dto/documents.dto';
import {
  assertSafeTemplate,
  fill,
  placeholdersOf,
  wrapPage,
} from './template-engine';

export function toTemplateResponse(
  t: DocumentTemplate,
): DocumentTemplateResponseDto {
  return {
    id: t.id,
    code: t.code,
    templateVersion: t.version,
    locale: t.locale,
    paperSize: t.paperSize,
    body: t.body,
    placeholders: placeholdersOf(t.body),
    active: t.active,
    createdAt: iso(t.createdAt),
    version: t.rowVersion,
  };
}

const DOC_INCLUDE = { file: { select: { mime: true } } } as const;
type DocRow = Prisma.RenderedDocumentGetPayload<{
  include: typeof DOC_INCLUDE;
}>;

function toDocResponse(d: DocRow): RenderedDocumentResponseDto {
  return {
    id: d.id,
    templateCode: d.templateCode,
    templateVersion: d.templateVersion,
    subjectType: d.subjectType,
    subjectId: d.subjectId,
    contentHash: d.contentHash,
    fileId: d.fileId,
    mime: d.file.mime,
    createdBy: d.createdBy,
    createdAt: iso(d.createdAt),
    printCount: d.printCount,
  };
}

function toPrintJobResponse(j: PrintJob): PrintJobResponseDto {
  return {
    id: j.id,
    renderedDocumentId: j.renderedDocumentId,
    printer: j.printer,
    copies: j.copies,
    status: j.status,
    reprint: j.reprint,
    requestedBy: j.requestedBy,
    createdAt: iso(j.createdAt),
    completedAt: iso(j.completedAt),
    failureReason: j.failureReason,
  };
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly storage: FileStorageService,
  ) {}

  // ---------------- templates ----------------

  /** Templates are immutable: posting a body for an existing code+locale creates the next version. Older versions stay for re-printing history. */
  async createTemplate(
    dto: CreateDocumentTemplateDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<DocumentTemplateResponseDto> {
    assertSafeTemplate(dto.body);
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /document-templates',
        request: dto,
      },
      async (tx) => {
        const last = await tx.documentTemplate.findFirst({
          where: { code: dto.code, locale: dto.locale },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        const t = await tx.documentTemplate.create({
          data: {
            code: dto.code,
            locale: dto.locale,
            paperSize: dto.paperSize,
            body: dto.body,
            version: (last?.version ?? 0) + 1,
            createdBy: actor.userId,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'DOCUMENT_TEMPLATE_CREATED',
          resourceType: 'document_template',
          resourceId: t.id,
          outcome: 'SUCCESS',
          detail: { code: t.code, locale: t.locale, version: t.version },
        });
        return toTemplateResponse(t);
      },
    );
  }

  async listTemplates(
    q: DocumentTemplateQueryDto,
  ): Promise<PageDto<DocumentTemplateResponseDto>> {
    const where: Prisma.DocumentTemplateWhereInput = {
      code: q.code,
      locale: q.locale,
      active: q.active,
    };
    const [rows, total] = await Promise.all([
      this.prisma.documentTemplate.findMany({
        where,
        orderBy: parseSort(
          q.sort,
          { code: 'code', version: 'version', createdAt: 'createdAt' },
          [{ code: 'asc' }, { locale: 'asc' }, { version: 'desc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.documentTemplate.count({ where }),
    ]);
    return toPage(rows.map(toTemplateResponse), total, q);
  }

  async getTemplate(id: string): Promise<DocumentTemplateResponseDto> {
    const t = await this.prisma.documentTemplate.findUnique({ where: { id } });
    if (!t) throw notFound('Document template', id);
    return toTemplateResponse(t);
  }

  async setTemplateActive(
    id: string,
    version: number,
    active: boolean,
    actor: Actor,
  ): Promise<DocumentTemplateResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const t = await tx.documentTemplate.findUnique({ where: { id } });
      if (!t) throw notFound('Document template', id);
      ensureVersion(t, version);
      if (t.active === active)
        throw businessRule(
          'INVALID_STATE',
          active
            ? 'The template version is already active'
            : 'The template version is already inactive',
        );
      const res = await tx.documentTemplate.updateMany({
        where: { id, rowVersion: version },
        data: { active, rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active
          ? 'DOCUMENT_TEMPLATE_ACTIVATED'
          : 'DOCUMENT_TEMPLATE_DEACTIVATED',
        resourceType: 'document_template',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toTemplateResponse(
        await tx.documentTemplate.findUniqueOrThrow({ where: { id } }),
      );
    });
  }

  // ---------------- rendering ----------------

  /**
   * Renders the newest ACTIVE version of the template with the caller's data, stores the result as a file and
   * records a rendered_document row. The data itself is not stored in the audit log (only its hash).
   */
  async render(
    dto: RenderDocumentDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<RenderedDocumentResponseDto> {
    const locale = dto.locale ?? DocumentLocale.AR;
    let written: string | null = null;
    try {
      return await this.idempotency.execute(
        {
          key,
          userId: actor.userId,
          operation: 'POST /documents',
          request: {
            templateCode: dto.templateCode,
            locale,
            subjectType: dto.subjectType,
            subjectId: dto.subjectId,
            data: dto.data,
          },
        },
        async (tx) => {
          const template = await tx.documentTemplate.findFirst({
            where: { code: dto.templateCode, locale, active: true },
            orderBy: { version: 'desc' },
          });
          if (!template) {
            throw businessRule(
              'TEMPLATE_NOT_FOUND',
              `No active template ${dto.templateCode} for locale ${locale}`,
            );
          }
          const html = wrapPage(fill(template.body, dto.data), {
            title: template.code,
            locale,
            paperSize: template.paperSize,
          });
          const bytes = Buffer.from(html, 'utf8');
          const contentHash = FileStorageService.sha256(bytes);
          written = await this.storage.save(bytes, 'html');
          const file = await tx.fileObject.create({
            data: {
              storagePath: written,
              originalName: `${template.code}-v${template.version}.html`,
              mime: 'text/html',
              sha256: contentHash,
              sizeBytes: bytes.length,
              uploadedBy: actor.userId,
              source: FileSource.PDF, // "generated document" (see README Decisions)
            },
          });
          const doc = await tx.renderedDocument.create({
            data: {
              templateCode: template.code,
              templateVersion: template.version,
              subjectType: dto.subjectType,
              subjectId: dto.subjectId,
              contentHash,
              fileId: file.id,
              createdBy: actor.userId,
            },
            include: DOC_INCLUDE,
          });
          await writeAudit(tx, {
            ...auditActor(actor),
            action: 'DOCUMENT_RENDERED',
            resourceType: 'rendered_document',
            resourceId: doc.id,
            outcome: 'SUCCESS',
            detail: {
              templateCode: template.code,
              templateVersion: template.version,
              subjectType: dto.subjectType,
              subjectId: dto.subjectId,
              contentHash,
            },
          });
          await writeOutbox(tx, {
            aggregateType: 'rendered_document',
            aggregateId: doc.id,
            eventType: 'DocumentRendered',
            payload: {
              documentId: doc.id,
              templateCode: template.code,
              templateVersion: template.version,
              subjectType: dto.subjectType,
              subjectId: dto.subjectId,
              fileId: file.id,
              occurredAt: new Date().toISOString(),
            },
          });
          return toDocResponse(doc);
        },
      );
    } catch (e) {
      if (written) await this.storage.remove(written);
      throw e;
    }
  }

  async listDocuments(
    q: RenderedDocumentQueryDto,
  ): Promise<PageDto<RenderedDocumentResponseDto>> {
    const where: Prisma.RenderedDocumentWhereInput = {
      subjectType: q.subjectType,
      subjectId: q.subjectId,
      templateCode: q.templateCode,
    };
    const [rows, total] = await Promise.all([
      this.prisma.renderedDocument.findMany({
        where,
        include: DOC_INCLUDE,
        orderBy: parseSort(
          q.sort,
          { createdAt: 'createdAt', templateCode: 'templateCode' },
          [{ createdAt: 'desc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.renderedDocument.count({ where }),
    ]);
    return toPage(rows.map(toDocResponse), total, q);
  }

  async getDocument(id: string): Promise<RenderedDocumentResponseDto> {
    const d = await this.prisma.renderedDocument.findUnique({
      where: { id },
      include: DOC_INCLUDE,
    });
    if (!d) throw notFound('Document', id);
    return toDocResponse(d);
  }

  /** The rendered page, integrity-checked, with an audit row (documents usually hold patient data). */
  async content(
    id: string,
    actor: Actor,
  ): Promise<{ mime: string; data: Buffer; name: string }> {
    const d = await this.prisma.renderedDocument.findUnique({
      where: { id },
      include: { file: true },
    });
    if (!d) throw notFound('Document', id);
    const data = await this.storage.read(d.file.storagePath, d.file.sha256);
    await this.prisma.$transaction((tx) =>
      writeAudit(tx, {
        ...auditActor(actor),
        action: 'DOCUMENT_VIEWED',
        resourceType: 'rendered_document',
        resourceId: id,
        outcome: 'SUCCESS',
      }),
    );
    return {
      mime: d.file.mime,
      data,
      name: d.file.originalName ?? `${d.id}.html`,
    };
  }

  // ---------------- printing ----------------

  createPrintJob(
    documentId: string,
    dto: CreatePrintJobDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<PrintJobResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: `POST /documents/${documentId}/print-jobs`,
        request: dto,
      },
      async (tx) => {
        const doc = await tx.renderedDocument.findUnique({
          where: { id: documentId },
        });
        if (!doc) throw notFound('Document', documentId);
        // increment first: concurrent requests each get a distinct count, so exactly one is the first print
        const updated = await tx.renderedDocument.update({
          where: { id: documentId },
          data: { printCount: { increment: 1 } },
        });
        const reprint = updated.printCount > 1;
        const job = await tx.printJob.create({
          data: {
            renderedDocumentId: documentId,
            printer: dto.printer,
            copies: dto.copies ?? 1,
            reprint,
            requestedBy: actor.userId,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: reprint
            ? 'DOCUMENT_REPRINT_REQUESTED'
            : 'DOCUMENT_PRINT_REQUESTED',
          resourceType: 'print_job',
          resourceId: job.id,
          outcome: 'SUCCESS',
          detail: {
            documentId,
            printer: dto.printer,
            copies: job.copies,
            printCount: updated.printCount,
          },
        });
        return toPrintJobResponse(job);
      },
    );
  }

  async listPrintJobs(
    q: PrintJobQueryDto,
  ): Promise<PageDto<PrintJobResponseDto>> {
    const where: Prisma.PrintJobWhereInput = {
      status: q.status,
      printer: q.printer,
      renderedDocumentId: q.documentId,
    };
    const [rows, total] = await Promise.all([
      this.prisma.printJob.findMany({
        where,
        orderBy: parseSort(
          q.sort,
          { createdAt: 'createdAt', status: 'status' },
          [{ createdAt: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.printJob.count({ where }),
    ]);
    return toPage(rows.map(toPrintJobResponse), total, q);
  }

  /** Called by the print agent (or a user) when a queued job finished. Only QUEUED jobs can change. */
  async updatePrintJobStatus(
    id: string,
    dto: UpdatePrintJobStatusDto,
    actor: Actor,
  ): Promise<PrintJobResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const job = await tx.printJob.findUnique({ where: { id } });
      if (!job) throw notFound('Print job', id);
      if (job.status !== PrintJobStatus.QUEUED)
        throw businessRule(
          'INVALID_STATE',
          `The print job is already ${job.status}`,
        );
      const res = await tx.printJob.updateMany({
        where: { id, status: PrintJobStatus.QUEUED },
        data: {
          status: dto.status,
          completedAt: new Date(),
          failureReason:
            dto.status === PrintJobStatus.FAILED ? dto.failureReason : null,
        },
      });
      if (res.count === 0)
        throw businessRule(
          'INVALID_STATE',
          'The print job was changed at the same time',
        );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: `PRINT_JOB_${dto.status}`,
        resourceType: 'print_job',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { failureReason: dto.failureReason ?? null },
      });
      return toPrintJobResponse(
        await tx.printJob.findUniqueOrThrow({ where: { id } }),
      );
    });
  }
}
