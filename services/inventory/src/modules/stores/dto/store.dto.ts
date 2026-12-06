import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';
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

export class CreateStoreDto {
  @ApiProperty({ example: 'Ward 2 floor stock' })
  @IsString()
  @Length(1, 100)
  name!: string;

  @ApiProperty({ enum: StoreType })
  @IsEnum(StoreType)
  storeType!: StoreType;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '1c9ec16d-ae2e-43d0-a221-7bd06a8ecc92',
    description: 'The store that supplies this one (usually the main store)',
  })
  @IsOptional()
  @IsUUID()
  parentStoreId?: string;
}
