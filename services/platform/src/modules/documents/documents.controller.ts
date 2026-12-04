import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  ApiIdempotencyKey,
  UuidParam,
} from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { VersionDto } from '../staff/dto/staff.dto';
import { DocumentsService } from './documents.service';
import {
  CreateDocumentTemplateDto,
  CreatePrintJobDto,
  DocumentTemplatePageDto,
  DocumentTemplateQueryDto,
  DocumentTemplateResponseDto,
  PrintJobPageDto,
  PrintJobQueryDto,
  PrintJobResponseDto,
  RenderDocumentDto,
  RenderedDocumentPageDto,
  RenderedDocumentQueryDto,
  RenderedDocumentResponseDto,
  UpdatePrintJobStatusDto,
} from './dto/documents.dto';

@ApiTags('Document templates')
@ApiBearerAuth()
@Controller('document-templates')
export class DocumentTemplatesController {
  constructor(private readonly service: DocumentsService) {}

  @Post()
  @RequirePermission(PERM.documentTemplateWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a template version',
    description: `Permission: ${PERM.documentTemplateWrite}. Versions are immutable: a new body for an existing code+locale becomes version n+1. Rendering always uses the newest ACTIVE version. 422 UNSAFE_TEMPLATE for scripts, event handlers, iframes or malformed placeholders.`,
  })
  @ApiCreatedResponse({ type: DocumentTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  create(
    @Body() dto: CreateDocumentTemplateDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<DocumentTemplateResponseDto> {
    return this.service.createTemplate(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.documentTemplateRead)
  @ApiOperation({
    summary: 'List template versions',
    description: `Permission: ${PERM.documentTemplateRead}. Filters code, locale, active. Sort: code, version, createdAt.`,
  })
  @ApiOkResponse({ type: DocumentTemplatePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: DocumentTemplateQueryDto) {
    return this.service.listTemplates(q);
  }

  @Get(':id')
  @RequirePermission(PERM.documentTemplateRead)
  @ApiOperation({
    summary: 'Get a template version with its placeholder list',
    description: `Permission: ${PERM.documentTemplateRead}.`,
  })
  @ApiOkResponse({ type: DocumentTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(
    @Param('id', UuidParam()) id: string,
  ): Promise<DocumentTemplateResponseDto> {
    return this.service.getTemplate(id);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.documentTemplateWrite)
  @ApiOperation({
    summary: 'Deactivate a template version',
    description: `Permission: ${PERM.documentTemplateWrite}. Rendering then falls back to the newest remaining active version.`,
  })
  @ApiOkResponse({ type: DocumentTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<DocumentTemplateResponseDto> {
    return this.service.setTemplateActive(id, dto.version, false, actor);
  }

  @Post(':id/activate')
  @HttpCode(200)
  @RequirePermission(PERM.documentTemplateWrite)
  @ApiOperation({
    summary: 'Activate a template version',
    description: `Permission: ${PERM.documentTemplateWrite}.`,
  })
  @ApiOkResponse({ type: DocumentTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  activate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<DocumentTemplateResponseDto> {
    return this.service.setTemplateActive(id, dto.version, true, actor);
  }
}

@ApiTags('Documents')
@ApiBearerAuth()
@Controller('documents')
export class DocumentsController {
  constructor(private readonly service: DocumentsService) {}

  @Post()
  @RequirePermission(PERM.documentRender)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Render a document from a template code and caller data',
    description: `Permission: ${PERM.documentRender}. The caller supplies every value (the platform reads no other service). Values are HTML-escaped. Output is a print-ready HTML page (right-to-left for AR) stored as a file. 422 reasons: TEMPLATE_NOT_FOUND, MISSING_TEMPLATE_DATA, INVALID_TEMPLATE_DATA. Writes DocumentRendered.`,
  })
  @ApiCreatedResponse({ type: RenderedDocumentResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  render(
    @Body() dto: RenderDocumentDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<RenderedDocumentResponseDto> {
    return this.service.render(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.documentRead)
  @ApiOperation({
    summary: 'List rendered documents',
    description: `Permission: ${PERM.documentRead}. Filters subjectType, subjectId, templateCode. Sort: createdAt, templateCode.`,
  })
  @ApiOkResponse({ type: RenderedDocumentPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: RenderedDocumentQueryDto) {
    return this.service.listDocuments(q);
  }

  @Get(':id')
  @RequirePermission(PERM.documentRead)
  @ApiOperation({
    summary: 'Get rendered document metadata',
    description: `Permission: ${PERM.documentRead}.`,
  })
  @ApiOkResponse({ type: RenderedDocumentResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(
    @Param('id', UuidParam()) id: string,
  ): Promise<RenderedDocumentResponseDto> {
    return this.service.getDocument(id);
  }

  @Get(':id/content')
  @RequirePermission(PERM.documentRead)
  @ApiProduces('text/html')
  @ApiOperation({
    summary: 'Open the rendered page',
    description: `Permission: ${PERM.documentRead}. Integrity-checked against contentHash and audited. Print it from the browser.`,
  })
  @ApiOkResponse({ description: 'HTML page', schema: { type: 'string' } })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  async content(
    @Param('id', UuidParam()) id: string,
    @CurrentActor() actor: Actor,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { mime, data, name } = await this.service.content(id, actor);
    res.setHeader('Cache-Control', 'no-store');
    // the page is printed, never scripted: block scripts even if a template slipped one through
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
    );
    return new StreamableFile(data, {
      type: `${mime}; charset=utf-8`,
      length: data.length,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
    });
  }

  @Post(':id/print-jobs')
  @RequirePermission(PERM.printJobWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Send a rendered document to a printer',
    description: `Permission: ${PERM.printJobWrite}. Creates a QUEUED print job and increases printCount. Jobs after the first are marked reprint=true and audited as reprints.`,
  })
  @ApiCreatedResponse({ type: PrintJobResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409)
  print(
    @Param('id', UuidParam()) id: string,
    @Body() dto: CreatePrintJobDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<PrintJobResponseDto> {
    return this.service.createPrintJob(id, dto, actor, key);
  }
}

@ApiTags('Print jobs')
@ApiBearerAuth()
@Controller('print-jobs')
export class PrintJobsController {
  constructor(private readonly service: DocumentsService) {}

  @Get()
  @RequirePermission(PERM.printJobRead)
  @ApiOperation({
    summary: 'List print jobs (the print agent polls status=QUEUED)',
    description: `Permission: ${PERM.printJobRead}. Filters status, printer, documentId. Sort: createdAt, status.`,
  })
  @ApiOkResponse({ type: PrintJobPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: PrintJobQueryDto) {
    return this.service.listPrintJobs(q);
  }

  @Patch(':id/status')
  @RequirePermission(PERM.printJobWrite)
  @ApiOperation({
    summary: 'Mark a print job PRINTED, FAILED or CANCELLED',
    description: `Permission: ${PERM.printJobWrite}. Only QUEUED jobs can change (422 INVALID_STATE). FAILED needs failureReason.`,
  })
  @ApiOkResponse({ type: PrintJobResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 422)
  updateStatus(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdatePrintJobStatusDto,
    @CurrentActor() actor: Actor,
  ): Promise<PrintJobResponseDto> {
    return this.service.updatePrintJobStatus(id, dto, actor);
  }
}
