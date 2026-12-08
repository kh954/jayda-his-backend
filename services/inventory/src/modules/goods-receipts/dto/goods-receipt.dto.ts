import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MONEY_PATTERN, QTY_PATTERN } from '../../stock/stock.format';

export class GoodsReceiptLineInputDto {
  @ApiProperty({
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @IsUUID()
  itemId!: string;

  @ApiPropertyOptional({
    example: 'PARA-2612',
    description:
      "Required for items that require a batch or an expiry. Leave it out for other items: they use the item's DEFAULT batch",
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  batchNo?: string;

  @ApiPropertyOptional({
    example: '2028-12-31',
    description: 'YYYY-MM-DD. Required for items that require an expiry',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'expiryDate must be YYYY-MM-DD' })
  expiryDate?: string;

  @ApiProperty({
    example: '100',
    description: "Decimal string in the item's base unit, > 0, max 3 decimals",
  })
  @Matches(QTY_PATTERN, {
    message: 'qty must be a decimal string with at most 3 decimals',
  })
  qty!: string;

  @ApiProperty({
    example: '0.5500',
    description: 'Decimal string, cost per base unit, max 4 decimals',
  })
  @Matches(MONEY_PATTERN, {
    message: 'unitCost must be a decimal string with at most 4 decimals',
  })
  unitCost!: string;
}

export class CreateGoodsReceiptDto {
  @ApiProperty({
    format: 'uuid',
    example: 'f2887236-d44a-4888-9646-f4d7f11d4284',
  })
  @IsUUID()
  supplierId!: string;

  @ApiProperty({
    format: 'uuid',
    example: '7d834340-6202-48c1-b90e-7c08dfd834d4',
  })
  @IsUUID()
  storeId!: string;

  @ApiPropertyOptional({
    example: '2026-12-06T08:00:00Z',
    description: 'When the goods arrived (ISO 8601). Default: now',
  })
  @IsOptional()
  @IsISO8601()
  receivedAt?: string;

  @ApiPropertyOptional({
    example: 'INV-77812',
    description: 'Supplier delivery note or invoice number',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierRef?: string;

  @ApiPropertyOptional({ example: 'Monthly delivery' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '3204c73b-aa68-4471-94e4-e21cdc3dbdb2',
    description:
      'Required when any line is a controlled item (ref platform.staff)',
  })
  @IsOptional()
  @IsUUID()
  witnessStaffId?: string;

  @ApiProperty({ type: [GoodsReceiptLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GoodsReceiptLineInputDto)
  lines!: GoodsReceiptLineInputDto[];
}

export class GoodsReceiptLineDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty({ example: 'PARA-2612' }) batchNo!: string;
  @ApiProperty({ type: String, nullable: true, example: '2028-12-31' })
  expiryDate!: string | null;
  @ApiProperty({ example: '100.000' }) qty!: string;
  @ApiProperty({ example: '0.5500' }) unitCost!: string;
  @ApiProperty({ description: 'true when this receipt created the batch' })
  newBatch!: boolean;
  @ApiProperty({ format: 'uuid', description: 'The RECEIPT stock_ledger row' })
  ledgerEntryId!: string;
}

export class GoodsReceiptDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'GR-000001' }) receiptNo!: string;
  @ApiProperty({ format: 'uuid' }) supplierId!: string;
  @ApiProperty({ format: 'uuid' }) storeId!: string;
  @ApiProperty({ example: '2026-12-06T08:00:00.000Z' }) receivedAt!: string;
  @ApiProperty({ format: 'uuid', description: 'ref platform.user_account' })
  receivedBy!: string;
  @ApiProperty({ type: String, nullable: true }) supplierRef!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ example: 1 }) version!: number;
  @ApiProperty({ type: [GoodsReceiptLineDto] }) lines!: GoodsReceiptLineDto[];
}
