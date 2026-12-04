import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  businessRule,
  notFound,
  validationFailed,
} from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { iso } from '../../common/utils/query';
import type { EnvVars } from '../../config/env.validation';
import { type FileObject, FileSource } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  FileResponseDto,
  UploadedFileLike,
  UploadFileDto,
} from './dto/files.dto';
import { FileStorageService } from './file-storage.service';

/** Allowed upload types, recognised from the file's first bytes (the browser's declared type is not trusted). */
const SIGNATURES: {
  mime: string;
  ext: string;
  test: (b: Buffer) => boolean;
}[] = [
  {
    mime: 'application/pdf',
    ext: 'pdf',
    test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  },
  {
    mime: 'image/png',
    ext: 'png',
    test: (b) =>
      b
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mime: 'image/jpeg',
    ext: 'jpg',
    test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    test: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

export function detectType(data: Buffer): { mime: string; ext: string } | null {
  return SIGNATURES.find((s) => data.length >= 12 && s.test(data)) ?? null;
}

export function toFileResponse(f: FileObject): FileResponseDto {
  return {
    id: f.id,
    originalName: f.originalName,
    mime: f.mime,
    sha256: f.sha256,
    sizeBytes: f.sizeBytes,
    source: f.source,
    uploadedBy: f.uploadedBy,
    retentionUntil: iso(f.retentionUntil),
    createdAt: iso(f.createdAt),
  };
}

/** Keeps a safe, short file name (no path parts, no control characters). */
function safeName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  // oxlint-disable-next-line no-control-regex
  return base.replace(/[\u0000-\u001f"]/g, '').slice(0, 200) || 'file';
}

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly storage: FileStorageService,
    private readonly config: ConfigService<EnvVars, true>,
  ) {}

  async upload(
    file: UploadedFileLike | undefined,
    dto: UploadFileDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<FileResponseDto> {
    if (!file) throw validationFailed('The multipart field "file" is required');
    if (file.size === 0 || file.buffer.length === 0)
      throw businessRule('EMPTY_FILE', 'The file is empty');
    const maxBytes =
      this.config.get('FILE_MAX_MB', { infer: true }) * 1024 * 1024;
    if (file.buffer.length > maxBytes)
      throw businessRule(
        'FILE_TOO_LARGE',
        `Files may be at most ${maxBytes / 1024 / 1024} MB`,
      );
    const type = detectType(file.buffer);
    if (!type)
      throw businessRule(
        'UNSUPPORTED_FILE_TYPE',
        'Only PDF, PNG, JPEG and WEBP files are accepted',
      );
    if (
      dto.source === FileSource.SIGNATURE &&
      type.mime === 'application/pdf'
    ) {
      throw businessRule(
        'UNSUPPORTED_FILE_TYPE',
        'A signature must be an image (PNG, JPEG or WEBP)',
      );
    }
    const retentionUntil = dto.retentionUntil
      ? new Date(dto.retentionUntil)
      : null;
    if (retentionUntil && retentionUntil <= new Date())
      throw businessRule(
        'INVALID_RETENTION',
        'retentionUntil must be in the future',
      );

    const sha256 = FileStorageService.sha256(file.buffer);
    const originalName = safeName(file.originalname);
    let written: string | null = null;
    try {
      return await this.idempotency.execute(
        {
          key,
          userId: actor.userId,
          operation: 'POST /files',
          request: {
            sha256,
            source: dto.source,
            retentionUntil: dto.retentionUntil ?? null,
            originalName,
          },
        },
        async (tx) => {
          written = await this.storage.save(file.buffer, type.ext);
          const f = await tx.fileObject.create({
            data: {
              storagePath: written,
              originalName,
              mime: type.mime,
              sha256,
              sizeBytes: file.buffer.length,
              uploadedBy: actor.userId,
              source: dto.source,
              retentionUntil,
            },
          });
          await writeAudit(tx, {
            ...auditActor(actor),
            action: 'FILE_UPLOADED',
            resourceType: 'file_object',
            resourceId: f.id,
            outcome: 'SUCCESS',
            detail: {
              sha256,
              source: dto.source,
              mime: type.mime,
              sizeBytes: f.sizeBytes,
            },
          });
          return toFileResponse(f);
        },
      );
    } catch (e) {
      if (written) await this.storage.remove(written); // the row was rolled back: do not keep an orphan file
      throw e;
    }
  }

  async get(id: string): Promise<FileResponseDto> {
    const f = await this.prisma.fileObject.findUnique({ where: { id } });
    if (!f) throw notFound('File', id);
    return toFileResponse(f);
  }

  /** Returns the bytes after an integrity check, and records the read in the audit log (files may hold patient data). */
  async download(
    id: string,
    actor: Actor,
  ): Promise<{ file: FileObject; data: Buffer }> {
    const f = await this.prisma.fileObject.findUnique({ where: { id } });
    if (!f) throw notFound('File', id);
    const data = await this.storage.read(f.storagePath, f.sha256);
    await this.prisma.$transaction((tx) =>
      writeAudit(tx, {
        ...auditActor(actor),
        action: 'FILE_DOWNLOADED',
        resourceType: 'file_object',
        resourceId: id,
        outcome: 'SUCCESS',
      }),
    );
    return { file: f, data };
  }
}
