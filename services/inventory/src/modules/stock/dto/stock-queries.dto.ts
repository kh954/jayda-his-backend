import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { QTY_PATTERN } from '../stock.format';

// ---- GET /items/{id}/stock ------------------------------------------------------------------

export class ItemStockBatchDto {
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty({ example: 'PARA-2601' }) batchNo!: string;
  @ApiProperty({ type: String, nullable: true, example: '2028-05-29' })
  expiryDate!: string | null;
  @ApiProperty() expired!: boolean;
  @ApiProperty({ example: '500.000' }) qty!: string;
}

export class ItemStockStoreDto {
  @ApiProperty({ format: 'uuid' }) storeId!: string;
  @ApiProperty({ example: 'Pharmacy' }) storeName!: string;
  @ApiProperty({
    example: '580.000',
    description: 'All batches held in this store, expired included',
  })
  totalQty!: string;
  @ApiProperty({
    example: '530.000',
    description: 'Batches that are not expired',
  })
  usableQty!: string;
  @ApiProperty({ type: [ItemStockBatchDto] }) batches!: ItemStockBatchDto[];
}

export class ItemStockDto {
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ example: 'DRG-0001' }) itemCode!: string;
  @ApiProperty({ example: 'Paracetamol 500 mg' }) itemNameEn!: string;
  @ApiProperty({ example: 'TABLET' }) baseUom!: string;
  @ApiProperty({ example: '1580.000' }) totalQty!: string;
  @ApiProperty({ example: '1530.000' }) usableQty!: string;
  @ApiProperty({ type: [ItemStockStoreDto] }) stores!: ItemStockStoreDto[];
}

// ---- GET /batches ---------------------------------------------------------------------------

export class BatchListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @IsOptional()
  @IsUUID()
  itemId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Only batches held in this store (non-zero balance there); qty is then the store balance',
  })
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({
    example: 30,
    description: 'Only batches whose expiry is within this many days',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  expiringWithinDays?: number;

  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description: 'Include batches already expired',
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  includeExpired: boolean = false;
}

export class BatchDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ example: 'DRG-0001' }) itemCode!: string;
  @ApiProperty({ example: 'PARA-2601' }) batchNo!: string;
  @ApiProperty({ type: String, nullable: true, example: '2028-05-29' })
  expiryDate!: string | null;
  @ApiProperty() expired!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) supplierId!:
    string | null;
  @ApiProperty({
    example: '0.5000',
    description: 'Cost of the first receipt of this batch',
  })
  unitCost!: string;
  @ApiProperty({ example: '2026-10-07T00:00:00.000Z' }) receivedAt!: string;
  @ApiProperty({
    example: '1500.000',
    description: 'Balance in storeId when given, else in all stores',
  })
  qty!: string;
  @ApiProperty({ example: 1 }) version!: number;
}

export class BatchPageDto {
  @ApiProperty({ type: [BatchDto] }) items!: BatchDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---- GET /batch-suggestions -----------------------------------------------------------------

export class BatchSuggestionQueryDto {
  @ApiProperty({
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @IsUUID()
  itemId!: string;

  @ApiProperty({
    format: 'uuid',
    example: '7d834340-6202-48c1-b90e-7c08dfd834d4',
  })
  @IsUUID()
  storeId!: string;

  @ApiProperty({
    example: '40',
    description: 'Decimal string in the base unit, > 0',
  })
  @Matches(QTY_PATTERN, {
    message: 'qty must be a decimal string with at most 3 decimals',
  })
  qty!: string;
}

export class SuggestedPickDto {
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty({ example: 'PARA-2509-NEAR' }) batchNo!: string;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-26' })
  expiryDate!: string | null;
  @ApiProperty({ example: '30.000' }) qty!: string;
}

export class BatchSuggestionDto {
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ format: 'uuid' }) storeId!: string;
  @ApiProperty({ example: '40.000' }) qty!: string;
  @ApiProperty({
    example: '530.000',
    description: 'Usable (not expired) stock of the item in the store',
  })
  availableQty!: string;
  @ApiProperty({
    type: [SuggestedPickDto],
    description:
      'First-expiring-first; expired batches skipped; batches without expiry last',
  })
  picks!: SuggestedPickDto[];
}
