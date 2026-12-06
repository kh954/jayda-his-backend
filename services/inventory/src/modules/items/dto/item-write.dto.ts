import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  BillTrigger,
  DeductTrigger,
  ItemCategory,
} from '../../../generated/prisma/client';
import { UOM_LIST } from '../item-rules';

const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;

export class CreateItemDto {
  @ApiProperty({
    example: 'DRG-0100',
    description: 'Unique. Letters, digits, dot, dash, underscore; max 30',
  })
  @Matches(CODE_PATTERN, {
    message: 'code must be 1-30 letters, digits, ".", "-" or "_"',
  })
  code!: string;

  @ApiPropertyOptional({
    example: 'BS-10023',
    description: 'Code in the old system',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  legacyCode?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    example: '628377a2-b8e2-4090-906c-7511848d2542',
  })
  @IsOptional()
  @IsUUID()
  familyId?: string;

  @ApiProperty({ example: 'إيبوبروفين ٤٠٠ مجم' })
  @IsString()
  @Length(1, 200)
  nameAr!: string;

  @ApiProperty({ example: 'Ibuprofen 400 mg' })
  @IsString()
  @Length(1, 200)
  nameEn!: string;

  @ApiPropertyOptional({ example: 'Ibuprofen' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  genericName?: string;

  @ApiProperty({ enum: ItemCategory })
  @IsEnum(ItemCategory)
  category!: ItemCategory;

  @ApiPropertyOptional({ example: '400 mg' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  strength?: string;

  @ApiPropertyOptional({ example: '20G' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  sizeSpec?: string;

  @ApiProperty({
    enum: UOM_LIST,
    example: 'TABLET',
    description: 'Base unit: every quantity of this item is in this unit',
  })
  @IsIn(UOM_LIST)
  baseUom!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  controlled?: boolean;

  @ApiPropertyOptional({
    description:
      'Default: true for controlled items or items that require an expiry, else false',
  })
  @IsOptional()
  @IsBoolean()
  requiresBatch?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresExpiry?: boolean;

  @ApiPropertyOptional({
    enum: DeductTrigger,
    description:
      'Default by category: DRUG and ANESTHETIC -> DISPENSE, others -> USAGE',
  })
  @IsOptional()
  @IsEnum(DeductTrigger)
  deductTrigger?: DeductTrigger;

  @ApiPropertyOptional({
    enum: BillTrigger,
    description:
      'Default by category: DRUG and ANESTHETIC -> DISPENSE, others -> USAGE',
  })
  @IsOptional()
  @IsEnum(BillTrigger)
  billTrigger?: BillTrigger;
}

/** Every field optional except version. Send only what changes. */
export class UpdateItemDto {
  @ApiProperty({
    example: 1,
    description: 'The item version you read (409 VERSION_STALE if it changed)',
  })
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({
    example: 'DRG-0100',
    description: 'Cannot change once the item has stock movements',
  })
  @IsOptional()
  @Matches(CODE_PATTERN, {
    message: 'code must be 1-30 letters, digits, ".", "-" or "_"',
  })
  code?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(50)
  legacyCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  familyId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 200)
  nameAr?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 200)
  nameEn?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(200)
  genericName?: string | null;

  @ApiPropertyOptional({ enum: ItemCategory })
  @IsOptional()
  @IsEnum(ItemCategory)
  category?: ItemCategory;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(50)
  strength?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(50)
  sizeSpec?: string | null;

  @ApiPropertyOptional({
    enum: UOM_LIST,
    description: 'Cannot change once the item has stock movements',
  })
  @IsOptional()
  @IsIn(UOM_LIST)
  baseUom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  controlled?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresBatch?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresExpiry?: boolean;

  @ApiPropertyOptional({ enum: DeductTrigger })
  @IsOptional()
  @IsEnum(DeductTrigger)
  deductTrigger?: DeductTrigger;

  @ApiPropertyOptional({ enum: BillTrigger })
  @IsOptional()
  @IsEnum(BillTrigger)
  billTrigger?: BillTrigger;

  @ApiPropertyOptional({
    description: 'Switch the item off or on (no hard deletes)',
  })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
