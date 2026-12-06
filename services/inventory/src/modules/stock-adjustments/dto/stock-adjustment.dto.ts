import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';

/** Signed decimal string, max 3 decimals: "-3", "12.5". Zero is refused in the service. */
export const SIGNED_QTY_PATTERN = /^-?\d{1,11}(\.\d{1,3})?$/;

export class CreateStockAdjustmentDto {
  @ApiProperty({
    format: 'uuid',
    example: '7d834340-6202-48c1-b90e-7c08dfd834d4',
  })
  @IsUUID()
  storeId!: string;

  @ApiProperty({
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @IsUUID()
  itemId!: string;

  @ApiProperty({
    format: 'uuid',
    example: '5018247c-814b-476f-bce4-dba4b6f3baec',
    description:
      'The batch to correct (DEFAULT batch for items without batch tracking)',
  })
  @IsUUID()
  batchId!: string;

  @ApiProperty({
    example: '-3',
    description: 'Signed decimal string, not 0. Negative takes stock out',
  })
  @Matches(SIGNED_QTY_PATTERN, {
    message: 'qtyDelta must be a signed decimal string with at most 3 decimals',
  })
  qtyDelta!: string;

  @ApiProperty({
    example: 'Broken strip found during shelf check',
    description: 'Mandatory: why the stock is corrected',
  })
  @IsString()
  @Length(3, 500)
  reasonNote!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '3204c73b-aa68-4471-94e4-e21cdc3dbdb2',
    description: 'ref platform.staff. Required for controlled items',
  })
  @IsOptional()
  @IsUUID()
  witnessStaffId?: string;
}

export class StockAdjustmentDto {
  @ApiProperty({ format: 'uuid', description: 'The ADJUST stock_ledger row' })
  ledgerEntryId!: string;
  @ApiProperty({
    format: 'uuid',
    description: 'ref_id of the ledger row (one per adjustment)',
  })
  adjustmentId!: string;
  @ApiProperty({ format: 'uuid' }) storeId!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty({ example: 'PARA-2601' }) batchNo!: string;
  @ApiProperty({ example: '-3.000' }) qtyDelta!: string;
  @ApiProperty({ example: '0.5000' }) unitCost!: string;
  @ApiProperty({
    example: '497.000',
    description: 'Balance of the batch in the store after the adjustment',
  })
  balanceAfter!: string;
  @ApiProperty() reasonNote!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  controlledDrugLogId!: string | null;
  @ApiProperty({ example: '2026-12-06T08:00:00.000Z' }) eventAt!: string;
}
