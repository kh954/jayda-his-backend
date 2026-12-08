import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { ItemCategory } from '../../../generated/prisma/client';

export class StockBalanceQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    example: '7d834340-6202-48c1-b90e-7c08dfd834d4',
  })
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @IsOptional()
  @IsUUID()
  itemId?: string;

  @ApiPropertyOptional({ enum: ItemCategory })
  @IsOptional()
  @IsEnum(ItemCategory)
  category?: ItemCategory;

  @ApiPropertyOptional({
    description:
      'Only batches expiring within this many days (expired batches included)',
    example: 30,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  nearExpiryDays?: number;
}

export class StockBalanceDto {
  @ApiProperty({ format: 'uuid' }) storeId!: string;
  @ApiProperty({ example: 'Pharmacy' }) storeName!: string;
  @ApiProperty({ format: 'uuid' }) itemId!: string;
  @ApiProperty({ example: 'DRG-0001' }) itemCode!: string;
  @ApiProperty({ example: 'Paracetamol 500 mg' }) itemNameEn!: string;
  @ApiProperty({ enum: ItemCategory }) category!: ItemCategory;
  @ApiProperty({ format: 'uuid' }) batchId!: string;
  @ApiProperty({ example: 'PARA-2601' }) batchNo!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2028-05-29',
    description: 'YYYY-MM-DD, null for batches without expiry',
  })
  expiryDate!: string | null;
  @ApiProperty({ description: 'expiryDate is before today' }) expired!: boolean;
  @ApiProperty({
    example: '500.000',
    description: 'Decimal string: sum of stock_ledger.qty_delta',
  })
  qty!: string;
}
