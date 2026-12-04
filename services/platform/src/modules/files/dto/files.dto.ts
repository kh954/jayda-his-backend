import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional } from 'class-validator';
import { FileSource } from '../../../generated/prisma/client';

/** The parts of a multer file this service uses (avoids an extra @types dependency). */
export interface UploadedFileLike {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Text fields of the multipart upload. The binary part "file" is read by the interceptor (documented in the controller). */
export class UploadFileDto {
  @ApiProperty({ enum: FileSource, example: FileSource.SCAN })
  @IsEnum(FileSource)
  source!: FileSource;

  @ApiPropertyOptional({
    example: '2046-12-31T00:00:00.000Z',
    description:
      'Keep at least until this date (legal retention). Must be in the future',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  retentionUntil?: string;
}

export class FileResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ nullable: true, type: String }) originalName!: string | null;
  @ApiProperty({ example: 'application/pdf' }) mime!: string;
  @ApiProperty() sha256!: string;
  @ApiProperty() sizeBytes!: number;
  @ApiProperty({ enum: FileSource }) source!: FileSource;
  @ApiProperty({ format: 'uuid' }) uploadedBy!: string;
  @ApiProperty({ nullable: true, type: String }) retentionUntil!: string | null;
  @ApiProperty() createdAt!: string;
}
