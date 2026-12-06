import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { StockLedgerReason } from '../../../generated/prisma/client';

export class StockLedgerQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ enum: StockLedgerReason })
  @IsOptional()
  @IsEnum(StockLedgerReason)
  reason?: StockLedgerReason;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Source document line, e.g. a dispense_line or goods_receipt_line id',
  })
  @IsOptional()
  @IsUUID()
  refId?: string;

  @ApiPropertyOptional({
    example: '2026-12-01T00:00:00Z',
    description: 'event_at from (ISO 8601)',
  })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-31T23:59:59Z',
    description: 'event_at to (ISO 8601)',
  })
  @IsOptional()
  @IsISO8601()
  to?: string;
}

export class StockLedgerEntryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) storeId!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty({ example: 'PARA-2601' }) batchNo!: string;
  @ApiProperty({ type: String, nullable: true, example: '2028-05-29' })
  expiryDate!: string | null;
  @ApiProperty({
    example: '-20.000',
    description: 'Decimal string. Negative takes stock out',
  })
  qtyDelta!: string;
  @ApiProperty({ enum: StockLedgerReason }) reason!: StockLedgerReason;
  @ApiProperty({ example: 'dispense_line' }) refType!: string;
  @ApiProperty({ format: 'uuid' }) refId!: string;
  @ApiProperty({ example: '0.5000' }) unitCost!: string;
  @ApiProperty({ example: '2026-12-06T10:00:00.000Z' }) eventAt!: string;
  @ApiProperty({ format: 'uuid', description: 'ref platform.user_account' })
  enteredBy!: string;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) reversalOf!:
    string | null;
}

export class StockLedgerPageDto {
  @ApiProperty({ type: [StockLedgerEntryDto] }) items!: StockLedgerEntryDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
