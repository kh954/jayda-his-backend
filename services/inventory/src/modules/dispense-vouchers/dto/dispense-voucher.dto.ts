import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DispenseVoucherStatus } from '../../../generated/prisma/client';
import { QTY_PATTERN } from '../../stock/stock.format';

export class DispenseLineInputDto {
  @ApiProperty({
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @IsUUID()
  itemId!: string;

  @ApiProperty({
    example: '20',
    description: "Decimal string in the item's base unit, > 0, max 3 decimals",
  })
  @Matches(QTY_PATTERN, {
    message: 'qty must be a decimal string with at most 3 decimals',
  })
  qty!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Optional: dispense only from this batch. Otherwise batches are picked first-expiring-first at issue',
  })
  @IsOptional()
  @IsUUID()
  batchId?: string;
}

export class CreateDispenseVoucherDto {
  @ApiProperty({
    format: 'uuid',
    example: '647134ff-e67a-47cc-b7f6-68283137ed80',
    description: 'ref access.patient',
  })
  @IsUUID()
  patientId!: string;

  @ApiPropertyOptional({
    example: 'Test Patient Three',
    description: 'Snapshot shown on the printed voucher. Never logged',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  patientName?: string;

  @ApiPropertyOptional({ example: 'TEST-MRN-0003' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  patientMrn?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '3c7d704c-fcfd-4dfb-901d-b6c633c683fc',
    description: 'ref access.visit',
  })
  @IsOptional()
  @IsUUID()
  visitId?: string;

  @ApiProperty({
    format: 'uuid',
    example: '7d834340-6202-48c1-b90e-7c08dfd834d4',
    description: 'The store the stock leaves from',
  })
  @IsUUID()
  storeId!: string;

  @ApiProperty({ type: [DispenseLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DispenseLineInputDto)
  lines!: DispenseLineInputDto[];
}

export class IssueDispenseVoucherDto {
  @ApiProperty({
    example: 1,
    description:
      'The voucher version you read (409 VERSION_STALE if it changed)',
  })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    format: 'uuid',
    example: '3204c73b-aa68-4471-94e4-e21cdc3dbdb2',
    description:
      'ref platform.staff. Required when any line is a controlled item',
  })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  witnessStaffId?: string | null;
}

export class CancelDispenseVoucherDto {
  @ApiProperty({
    example: 2,
    description:
      'The voucher version you read (409 VERSION_STALE if it changed)',
  })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({
    example: 'Patient discharged before administration',
    description: 'Mandatory: why the voucher is cancelled',
  })
  @IsString()
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '3204c73b-aa68-4471-94e4-e21cdc3dbdb2',
    description:
      'ref platform.staff. Required when an ISSUED voucher with a controlled line is cancelled (controlled stock goes back)',
  })
  @IsOptional()
  @IsUUID()
  witnessStaffId?: string;
}

export class DispensePickDto {
  @ApiProperty({ format: 'uuid' }) ledgerEntryId!: string;
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty({ example: 'PARA-2509-NEAR' }) batchNo!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-26' })
  expiryDate!: string | null;
  @ApiProperty({
    example: '20.000',
    description: 'Quantity taken from this batch (positive)',
  })
  qty!: string;
  @ApiProperty({
    description:
      'true when the voucher was cancelled and this pick was put back (a reversal row exists)',
  })
  reversed!: boolean;
}

export class DispenseLineDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ example: 'DRG-0001' }) itemCode!: string;
  @ApiProperty({ example: 'Paracetamol 500 mg' }) itemNameEn!: string;
  @ApiProperty() controlled!: boolean;
  @ApiProperty({ example: '20.000' }) qty!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description: 'The batch asked for at creation, if any',
  })
  requestedBatchId!: string | null;
  @ApiProperty({
    type: [DispensePickDto],
    description:
      'Batches actually taken, read from stock_ledger. Empty while DRAFT',
  })
  picks!: DispensePickDto[];
}

export class DispenseVoucherDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'DV-000002' }) voucherNo!: string;
  @ApiProperty({ format: 'uuid' }) patientId!: string;
  @ApiProperty({ type: String, nullable: true }) patientName!: string | null;
  @ApiProperty({ type: String, nullable: true }) patientMrn!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) visitId!:
    string | null;
  @ApiProperty({ format: 'uuid' }) storeId!: string;
  @ApiProperty({ enum: DispenseVoucherStatus }) status!: DispenseVoucherStatus;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description: 'ref platform.staff',
  })
  issuedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) issuedAt!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    description: 'ref platform.user_account',
  })
  cancelledBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelledAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelReason!: string | null;
  @ApiProperty({ example: '2026-12-06T08:00:00.000Z' }) createdAt!: string;
  @ApiProperty({
    example: 1,
    description: 'row_version: send it back to issue',
  })
  version!: number;
  @ApiProperty({ type: [DispenseLineDto] }) lines!: DispenseLineDto[];
}
