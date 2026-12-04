import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDefined,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ToBoolean, Trim } from '../../../common/utils/transform';

export const SETTING_KEY_REGEX = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,4}$/;

export class UpsertSettingDto {
  @ApiProperty({
    example: '11:00',
    description:
      'Any JSON value (text, number, boolean, object, list). At most 10 000 characters as JSON',
  })
  @IsDefined()
  value!: unknown;

  @ApiPropertyOptional({
    example:
      'Discharge cutoff time (to be confirmed with the hospital: 8 AM or 11 AM)',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  description?: string;

  @ApiPropertyOptional({
    example: 1,
    description: 'Required when the setting already exists',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class SettingResponseDto {
  @ApiProperty({ example: 'discharge.cutoff_time' }) key!: string;
  @ApiProperty({ description: 'JSON value' }) value!: unknown;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class SettingPageDto {
  @ApiProperty({ type: [SettingResponseDto] }) items!: SettingResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class SettingQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: 'discharge.',
    description: 'Keys starting with this text',
  })
  @IsOptional()
  @Matches(/^[a-z0-9_.]{1,100}$/)
  prefix?: string;
}

// ---------------- reference codes ----------------

export const REF_SYSTEM_REGEX = /^[A-Z][A-Z0-9_]{1,29}$/;

export class CreateReferenceCodeDto {
  @ApiProperty({
    example: 'ICD10',
    description:
      'UPPER_SNAKE code system: ICD10, GOVERNORATE, NATIONALITY, ...',
  })
  @Matches(REF_SYSTEM_REGEX, { message: 'system must be UPPER_SNAKE' })
  system!: string;

  @ApiProperty({
    example: 'O82',
    description: 'Stored in upper case, unique inside the system',
  })
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/, {
    message: 'code must be 1 to 30 letters, digits, dot, dash or underscore',
  })
  code!: string;

  @ApiProperty({ example: 'ولادة قيصرية' })
  @Trim()
  @IsString()
  @Length(1, 300)
  nameAr!: string;

  @ApiPropertyOptional({
    example: 'Encounter for cesarean delivery without indication',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 300)
  nameEn?: string;
}

export class UpdateReferenceCodeDto {
  @ApiPropertyOptional({ example: 'ولادة قيصرية بدون سبب' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 300)
  nameAr?: string;

  @ApiPropertyOptional({ nullable: true })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 300)
  nameEn?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ReferenceCodeQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'ICD10' })
  @IsOptional()
  @Matches(REF_SYSTEM_REGEX)
  system?: string;

  @ApiPropertyOptional({ description: 'Search in code and both names' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  q?: string;

  @ApiPropertyOptional({ type: Boolean })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ReferenceCodeResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() system!: string;
  @ApiProperty() code!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ nullable: true, type: String }) nameEn!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class ReferenceCodePageDto {
  @ApiProperty({ type: [ReferenceCodeResponseDto] })
  items!: ReferenceCodeResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class ReferenceSystemDto {
  @ApiProperty() system!: string;
  @ApiProperty() total!: number;
  @ApiProperty() active!: number;
}
