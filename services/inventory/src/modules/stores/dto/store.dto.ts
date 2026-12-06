import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { StoreType } from '../../../generated/prisma/client';

export class StoreListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: StoreType })
  @IsOptional()
  @IsEnum(StoreType)
  storeType?: StoreType;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Omit to list active and inactive stores',
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  active?: boolean;
}

export class StoreDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Pharmacy' }) name!: string;
  @ApiProperty({ enum: StoreType }) storeType!: StoreType;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  parentStoreId!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ example: 1 }) version!: number;
}

export class StorePageDto {
  @ApiProperty({ type: [StoreDto] }) items!: StoreDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
