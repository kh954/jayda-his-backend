import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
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
import {
  FileResponseDto,
  type UploadedFileLike,
  UploadFileDto,
} from './dto/files.dto';
import { FilesService } from './files.service';

/** Hard cap for the multipart parser (twice FILE_MAX_MB's maximum). The real limit is checked in the service (422 FILE_TOO_LARGE). */
const PARSER_LIMIT_BYTES = 100 * 1024 * 1024;

@ApiTags('Files')
@ApiBearerAuth()
@Controller('files')
export class FilesController {
  constructor(private readonly service: FilesService) {}

  @Post()
  @RequirePermission(PERM.fileUpload)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: PARSER_LIMIT_BYTES, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'source'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'PDF, PNG, JPEG or WEBP',
        },
        source: {
          type: 'string',
          enum: ['SCAN', 'SIGNATURE', 'PDF', 'UPLOAD'],
          example: 'SCAN',
        },
        retentionUntil: {
          type: 'string',
          format: 'date-time',
          example: '2046-12-31T00:00:00.000Z',
          description: 'Optional, must be in the future',
        },
      },
    },
  })
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Upload a scan, signature or document',
    description: `Permission: ${PERM.fileUpload}. multipart/form-data with fields file, source, retentionUntil (optional). The type is recognised from the content (PDF, PNG, JPEG, WEBP). Signatures must be images. 422 reasons: EMPTY_FILE, FILE_TOO_LARGE (FILE_MAX_MB, default 10), UNSUPPORTED_FILE_TYPE, INVALID_RETENTION. Use the returned id in other services (e.g. clinical form_signature.signature_file_id).`,
  })
  @ApiCreatedResponse({ type: FileResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  upload(
    @UploadedFile() file: UploadedFileLike | undefined,
    @Body() dto: UploadFileDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<FileResponseDto> {
    return this.service.upload(file, dto, actor, key);
  }

  @Get(':id')
  @RequirePermission(PERM.fileRead)
  @ApiOperation({
    summary: 'File metadata',
    description: `Permission: ${PERM.fileRead}.`,
  })
  @ApiOkResponse({ type: FileResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<FileResponseDto> {
    return this.service.get(id);
  }

  @Get(':id/content')
  @RequirePermission(PERM.fileRead)
  @ApiProduces(
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'text/html',
  )
  @ApiOperation({
    summary: 'Download the file',
    description: `Permission: ${PERM.fileRead}. The content is checked against its SHA-256 first (500 FILE_INTEGRITY_FAILED / FILE_MISSING otherwise). Every download is audited.`,
  })
  @ApiOkResponse({
    description: 'The file bytes',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  async content(
    @Param('id', UuidParam()) id: string,
    @CurrentActor() actor: Actor,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { file, data } = await this.service.download(id, actor);
    res.setHeader('X-Content-SHA256', file.sha256);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(data, {
      type: file.mime,
      length: data.length,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(file.originalName ?? `${file.id}`)}`,
    });
  }
}
