import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ToBoolean, Trim } from '../../../common/utils/transform';
import {
  DocumentLocale,
  PaperSize,
  PrintJobStatus,
} from '../../../generated/prisma/client';

export const TEMPLATE_CODE_REGEX = /^[A-Z][A-Z0-9_]{1,59}$/;
export const SUBJECT_TYPE_REGEX = /^[a-z][a-z0-9_]{1,59}$/;

// ---------------- templates ----------------

export class CreateDocumentTemplateDto {
  @ApiProperty({
    example: 'ADMISSION_PERMIT',
    description:
      'UPPER_SNAKE. A new body for an existing code+locale becomes the next version',
  })
  @Matches(TEMPLATE_CODE_REGEX, {
    message: 'code must be UPPER_SNAKE (2 to 60 characters)',
  })
  code!: string;

  @ApiProperty({ enum: DocumentLocale, example: DocumentLocale.AR })
  @IsEnum(DocumentLocale)
  locale!: DocumentLocale;

  @ApiProperty({ enum: PaperSize, example: PaperSize.A5 })
  @IsEnum(PaperSize)
  paperSize!: PaperSize;

  @ApiProperty({
    example:
      '<h1>تصريح دخول</h1><p>المريضة: {{ patientName }}</p><p>رقم الملف: {{ mrn }}</p><p>الغرفة: {{ room }}</p>',
    description:
      'HTML with {{ placeholders }}. No scripts, event handlers, iframes',
  })
  @IsString()
  @Length(1, 200_000)
  body!: string;
}

export class DocumentTemplateQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'ADMISSION_PERMIT' })
  @IsOptional()
  @Matches(TEMPLATE_CODE_REGEX)
  code?: string;

  @ApiPropertyOptional({ enum: DocumentLocale })
  @IsOptional()
  @IsEnum(DocumentLocale)
  locale?: DocumentLocale;

  @ApiPropertyOptional({ type: Boolean })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class DocumentTemplateResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() templateVersion!: number;
  @ApiProperty({ enum: DocumentLocale }) locale!: DocumentLocale;
  @ApiProperty({ enum: PaperSize }) paperSize!: PaperSize;
  @ApiProperty() body!: string;
  @ApiProperty({
    type: [String],
    description: 'Values the caller must supply when rendering',
  })
  placeholders!: string[];
  @ApiProperty() active!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ description: 'Row version for activate / deactivate' })
  version!: number;
}

export class DocumentTemplatePageDto {
  @ApiProperty({ type: [DocumentTemplateResponseDto] })
  items!: DocumentTemplateResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- rendered documents ----------------

export class RenderDocumentDto {
  @ApiProperty({ example: 'ADMISSION_PERMIT' })
  @Matches(TEMPLATE_CODE_REGEX, { message: 'templateCode must be UPPER_SNAKE' })
  templateCode!: string;

  @ApiPropertyOptional({ enum: DocumentLocale, default: DocumentLocale.AR })
  @IsOptional()
  @IsEnum(DocumentLocale)
  locale?: DocumentLocale;

  @ApiProperty({
    example: 'stay',
    description:
      'What the document is about, in the calling service (lower snake)',
  })
  @Matches(SUBJECT_TYPE_REGEX, {
    message: 'subjectType must be lower snake case',
  })
  subjectType!: string;

  @ApiProperty({
    format: 'uuid',
    example: '3c7d704c-fcfd-4dfb-901d-b6c633c683fc',
  })
  @IsUUID()
  subjectId!: string;

  @ApiProperty({
    example: {
      patientName: 'مريضة تجريبية ٣',
      mrn: 'MRN-000003',
      room: '101',
      admittedAt: '2026-12-04 10:30',
    },
    description:
      'Values for the placeholders (text, numbers, booleans; nested objects for dotted names). The platform does not look anything up',
  })
  @IsObject()
  data!: Record<string, unknown>;
}

export class RenderedDocumentQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'stay' })
  @IsOptional()
  @Matches(SUBJECT_TYPE_REGEX)
  subjectType?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({ example: 'ADMISSION_PERMIT' })
  @IsOptional()
  @Matches(TEMPLATE_CODE_REGEX)
  templateCode?: string;
}

export class RenderedDocumentResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() templateCode!: string;
  @ApiProperty() templateVersion!: number;
  @ApiProperty() subjectType!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({ description: 'SHA-256 of the rendered content' })
  contentHash!: string;
  @ApiProperty({ format: 'uuid' }) fileId!: string;
  @ApiProperty({ example: 'text/html' }) mime!: string;
  @ApiProperty({ format: 'uuid' }) createdBy!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty({
    description: 'How many print jobs were created for this document',
  })
  printCount!: number;
}

export class RenderedDocumentPageDto {
  @ApiProperty({ type: [RenderedDocumentResponseDto] })
  items!: RenderedDocumentResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- print jobs ----------------

export class CreatePrintJobDto {
  @ApiProperty({
    example: 'RECEPTION-1',
    description: 'Printer name as configured on the print server',
  })
  @Trim()
  @IsString()
  @Length(1, 100)
  printer!: string;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1, maximum: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  copies?: number;
}

export class UpdatePrintJobStatusDto {
  @ApiProperty({
    enum: [
      PrintJobStatus.PRINTED,
      PrintJobStatus.FAILED,
      PrintJobStatus.CANCELLED,
    ],
  })
  @IsIn([
    PrintJobStatus.PRINTED,
    PrintJobStatus.FAILED,
    PrintJobStatus.CANCELLED,
  ])
  status!: PrintJobStatus;

  @ApiPropertyOptional({
    example: 'Paper jam',
    description: 'Required when status is FAILED',
  })
  @Trim()
  @ValidateIf(
    (o: UpdatePrintJobStatusDto) =>
      o.status === PrintJobStatus.FAILED || o.failureReason !== undefined,
  )
  @IsString()
  @Length(2, 500)
  failureReason?: string;
}

export class PrintJobQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PrintJobStatus })
  @IsOptional()
  @IsEnum(PrintJobStatus)
  status?: PrintJobStatus;

  @ApiPropertyOptional({ example: 'RECEPTION-1' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  printer?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  documentId?: string;
}

export class PrintJobResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) renderedDocumentId!: string;
  @ApiProperty() printer!: string;
  @ApiProperty() copies!: number;
  @ApiProperty({ enum: PrintJobStatus }) status!: PrintJobStatus;
  @ApiProperty({
    description: 'True when the document had been printed before (a reprint)',
  })
  reprint!: boolean;
  @ApiProperty({ format: 'uuid' }) requestedBy!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ nullable: true, type: String }) completedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) failureReason!: string | null;
}

export class PrintJobPageDto {
  @ApiProperty({ type: [PrintJobResponseDto] }) items!: PrintJobResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
