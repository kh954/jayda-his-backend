import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ToBoolean, Trim } from '../../../common/utils/transform';

export const CODE_REGEX = /^[A-Z][A-Z0-9_]{1,49}$/;

export class VersionDto {
  @ApiProperty({
    example: 1,
    description:
      'Current version of the record (409 VERSION_STALE if it changed)',
  })
  @IsInt()
  @Min(1)
  version!: number;
}

class ActiveQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search in code and names' })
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

// ---------------- specialties ----------------

export class CreateSpecialtyDto {
  @ApiProperty({ example: 'GYNECOLOGY', description: 'UPPER_SNAKE, unique' })
  @Matches(CODE_REGEX, {
    message: 'code must be UPPER_SNAKE (2 to 50 characters)',
  })
  code!: string;

  @ApiProperty({ example: 'أمراض النساء' })
  @Trim()
  @IsString()
  @Length(2, 100)
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Gynecology' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  nameEn?: string;
}

export class UpdateSpecialtyDto {
  @ApiPropertyOptional({ example: 'أمراض النساء والتوليد' })
  @Trim()
  @ValidateIf((o: UpdateSpecialtyDto) => o.nameAr !== undefined)
  @IsString()
  @Length(2, 100)
  nameAr?: string;

  @ApiPropertyOptional({
    example: 'Obstetrics and Gynecology',
    nullable: true,
    description: 'Send null to clear',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  nameEn?: string | null;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class SpecialtyQueryDto extends ActiveQueryDto {}

export class SpecialtyResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ nullable: true, type: String }) nameEn!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ description: 'Active clinics of this specialty' })
  activeClinics!: number;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class SpecialtyPageDto {
  @ApiProperty({ type: [SpecialtyResponseDto] }) items!: SpecialtyResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- clinics ----------------

export class CreateClinicDto {
  @ApiProperty({ format: 'uuid', description: 'An active specialty' })
  @IsUUID()
  specialtyId!: string;

  @ApiProperty({ example: 'عيادة النساء ١' })
  @Trim()
  @IsString()
  @Length(2, 100)
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Gynecology clinic 1' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  nameEn?: string;

  @ApiPropertyOptional({ example: 'Ground floor, room 4' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 200)
  location?: string;

  @ApiProperty({
    example: 15,
    minimum: 5,
    maximum: 240,
    description: 'Default slot length in minutes',
  })
  @IsInt()
  @Min(5)
  @Max(240)
  defaultSlotMinutes!: number;
}

export class UpdateClinicDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Move the clinic to another active specialty',
  })
  @ValidateIf((o: UpdateClinicDto) => o.specialtyId !== undefined)
  @IsUUID()
  specialtyId?: string;

  @ApiPropertyOptional({ example: 'عيادة النساء الرئيسية' })
  @Trim()
  @ValidateIf((o: UpdateClinicDto) => o.nameAr !== undefined)
  @IsString()
  @Length(2, 100)
  nameAr?: string;

  @ApiPropertyOptional({ nullable: true, description: 'Send null to clear' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  nameEn?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'First floor, room 12',
    description: 'Send null to clear',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 200)
  location?: string | null;

  @ApiPropertyOptional({
    example: 20,
    description:
      'Used for new doctor assignments; existing schedules keep their own slot length',
  })
  @ValidateIf((o: UpdateClinicDto) => o.defaultSlotMinutes !== undefined)
  @IsInt()
  @Min(5)
  @Max(240)
  defaultSlotMinutes?: number;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ClinicQueryDto extends ActiveQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  specialtyId?: string;
}

export class ClinicResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) specialtyId!: string;
  @ApiProperty() specialtyCode!: string;
  @ApiProperty() specialtyNameAr!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ nullable: true, type: String }) nameEn!: string | null;
  @ApiProperty({ nullable: true, type: String }) location!: string | null;
  @ApiProperty() defaultSlotMinutes!: number;
  @ApiProperty() active!: boolean;
  @ApiProperty({ description: 'Active doctors serving here' })
  activeDoctors!: number;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class ClinicPageDto {
  @ApiProperty({ type: [ClinicResponseDto] }) items!: ClinicResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- appointment types ----------------

export class CreateAppointmentTypeDto {
  @ApiProperty({
    example: 'NEW_VISIT',
    description:
      'UPPER_SNAKE, unique (e.g. NEW_VISIT, FOLLOW_UP, SCAN, PROCEDURE)',
  })
  @Matches(CODE_REGEX, {
    message: 'code must be UPPER_SNAKE (2 to 50 characters)',
  })
  code!: string;

  @ApiProperty({ example: 'كشف جديد' })
  @Trim()
  @IsString()
  @Length(2, 100)
  nameAr!: string;

  @ApiPropertyOptional({ example: 'New visit' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  nameEn?: string;

  @ApiProperty({ example: 15, minimum: 5, maximum: 480 })
  @IsInt()
  @Min(5)
  @Max(480)
  durationMinutes!: number;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'billing.service_catalog id of the fee (prices stay in billing; not checked in this phase)',
  })
  @IsOptional()
  @IsUUID()
  feeServiceId?: string;
}

export class UpdateAppointmentTypeDto {
  @ApiPropertyOptional({ example: 'كشف أول مرة' })
  @Trim()
  @ValidateIf((o: UpdateAppointmentTypeDto) => o.nameAr !== undefined)
  @IsString()
  @Length(2, 100)
  nameAr?: string;

  @ApiPropertyOptional({ nullable: true })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  nameEn?: string | null;

  @ApiPropertyOptional({ example: 20 })
  @ValidateIf((o: UpdateAppointmentTypeDto) => o.durationMinutes !== undefined)
  @IsInt()
  @Min(5)
  @Max(480)
  durationMinutes?: number;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  feeServiceId?: string | null;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class AppointmentTypeQueryDto extends ActiveQueryDto {}

export class AppointmentTypeResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ nullable: true, type: String }) nameEn!: string | null;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty({ nullable: true, type: String }) feeServiceId!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class AppointmentTypePageDto {
  @ApiProperty({ type: [AppointmentTypeResponseDto] })
  items!: AppointmentTypeResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
