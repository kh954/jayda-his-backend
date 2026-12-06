import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import {
  BillTrigger,
  DeductTrigger,
  ItemCategory,
} from '../../../generated/prisma/client';

/** "true"/"false" query strings to booleans (anything else stays as is and fails validation). */
const toBool = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

export const ITEM_SORT_FIELDS = [
  'code',
  'nameEn',
  'nameAr',
  'createdAt',
] as const;

export class ItemListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Search in code, legacy code, Arabic and English name, generic name, and exact barcode',
    example: 'para',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ItemCategory })
  @IsOptional()
  @IsEnum(ItemCategory)
  category?: ItemCategory;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  familyId?: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  controlled?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Omit to list active and inactive items',
  })
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({
    description: `Comma separated, prefix - for descending. Fields: ${ITEM_SORT_FIELDS.join(', ')}. Default: code`,
    example: 'nameEn',
  })
  @IsOptional()
  @IsString()
  declare sort?: string;
}

export class ItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'DRG-0001' }) code!: string;
  @ApiProperty({ type: String, nullable: true }) legacyCode!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) familyId!:
    string | null;
  @ApiProperty({ example: 'باراسيتامول ٥٠٠ مجم' }) nameAr!: string;
  @ApiProperty({ example: 'Paracetamol 500 mg' }) nameEn!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Paracetamol' })
  genericName!: string | null;
  @ApiProperty({ enum: ItemCategory }) category!: ItemCategory;
  @ApiProperty({ type: String, nullable: true, example: '500 mg' }) strength!:
    string | null;
  @ApiProperty({ type: String, nullable: true, example: '20G' }) sizeSpec!:
    string | null;
  @ApiProperty({ example: 'TABLET' }) baseUom!: string;
  @ApiProperty() controlled!: boolean;
  @ApiProperty() requiresBatch!: boolean;
  @ApiProperty() requiresExpiry!: boolean;
  @ApiProperty({ enum: DeductTrigger }) deductTrigger!: DeductTrigger;
  @ApiProperty({ enum: BillTrigger }) billTrigger!: BillTrigger;
  @ApiProperty() active!: boolean;
  @ApiProperty({
    example: 1,
    description: 'row_version, send it back on updates',
  })
  version!: number;
}

export class ItemPageDto {
  @ApiProperty({ type: [ItemDto] }) items!: ItemDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class ItemFamilyRefDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty() nameEn!: string;
}

export class ItemBarcodeDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: '6220000000011' }) barcode!: string;
}

export class UnitConversionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'BOX' }) fromUom!: string;
  @ApiProperty({ example: 'TABLET' }) toUom!: string;
  @ApiProperty({
    example: '20.000000',
    description: '1 fromUom = factor toUom (decimal string)',
  })
  factor!: string;
}

export class ItemDetailDto extends ItemDto {
  @ApiProperty({ type: ItemFamilyRefDto, nullable: true })
  family!: ItemFamilyRefDto | null;
  @ApiProperty({ type: [ItemBarcodeDto], description: 'Active barcodes' })
  barcodes!: ItemBarcodeDto[];
  @ApiProperty({
    type: [UnitConversionDto],
    description: 'Active unit conversions',
  })
  unitConversions!: UnitConversionDto[];
}
