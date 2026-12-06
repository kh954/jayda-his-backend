import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsEnum, IsInt, IsOptional, IsString, Length, Matches, MaxLength, Min, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { PHONE_REGEX, Trim } from '../../../common/utils/transform';
import { BloodGroup, MaritalStatus, PatientStatus, Sex } from '../../../generated/prisma/client';

/** Body of POST /patients. Everything except the Arabic name is optional at this level: the service enforces the rules that depend on other fields. */
export class CreatePatientDto {
  @ApiProperty({ example: 'مريضة تجريبية', description: 'Full name in Arabic (required)', maxLength: 200 })
  @Trim()
  @IsString()
  @Length(1, 200)
  fullNameAr!: string;

  @ApiPropertyOptional({ example: 'Test Patient', maxLength: 200 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  fullNameEn?: string;

  @ApiPropertyOptional({
    example: '29203150100123',
    description:
      '14 digits. When given, birth date and sex are derived from it. Unique across patients. Babies and foreigners may have none.',
  })
  @IsOptional()
  @Trim()
  @Matches(/^\d{14}$/, { message: 'nationalId must be exactly 14 digits' })
  nationalId?: string;

  @ApiPropertyOptional({
    example: '1992-03-15',
    description: 'YYYY-MM-DD. If a national id is also sent, it must match the id.',
  })
  @IsOptional()
  @Trim()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'birthDate must look like YYYY-MM-DD' })
  birthDate?: string;

  @ApiPropertyOptional({
    enum: Sex,
    description: 'Required when there is no national id. If a national id is sent, it must match the id.',
  })
  @IsOptional()
  @IsEnum(Sex)
  sex?: Sex;

  @ApiPropertyOptional({ example: 'Egyptian' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  nationality?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  religion?: string;

  @ApiPropertyOptional({ enum: MaritalStatus })
  @IsOptional()
  @IsEnum(MaritalStatus)
  maritalStatus?: MaritalStatus;

  @ApiPropertyOptional({ enum: BloodGroup })
  @IsOptional()
  @IsEnum(BloodGroup)
  bloodGroup?: BloodGroup;

  @ApiPropertyOptional({ example: '01000000001', description: 'Digits with an optional leading +' })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'phone must be 7 to 15 digits with an optional leading +' })
  phone?: string;

  @ApiPropertyOptional({ example: '01000000001' })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'whatsapp must be 7 to 15 digits with an optional leading +' })
  whatsapp?: string;

  @ApiPropertyOptional({ example: 'patient@example.com' })
  @IsOptional()
  @Trim()
  @IsEmail()
  @MaxLength(200)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ example: 'Cairo' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  governorate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  occupation?: string;

  @ApiPropertyOptional({ description: 'How the patient heard about the hospital' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  referralSource?: string;
}

/**
 * Body of PATCH /patients/:id. Send `version` plus ONLY the fields you want to change.
 * Send `null` to clear an optional field. National id, birth date and sex are not editable here
 * (identity corrections need their own rule), and neither are mrn and status.
 */
export class UpdatePatientDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @Trim()
  @ValidateIf((o: UpdatePatientDto) => o.fullNameAr !== undefined)
  @IsString()
  @Length(1, 200)
  fullNameAr?: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 200 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  fullNameEn?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  nationality?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  religion?: string | null;

  @ApiPropertyOptional({ enum: MaritalStatus, nullable: true })
  @IsOptional()
  @IsEnum(MaritalStatus)
  maritalStatus?: MaritalStatus | null;

  @ApiPropertyOptional({ enum: BloodGroup, nullable: true })
  @IsOptional()
  @IsEnum(BloodGroup)
  bloodGroup?: BloodGroup | null;

  @ApiPropertyOptional({ nullable: true, example: '+201001234567' })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'phone must be 7 to 15 digits with an optional leading +' })
  phone?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'whatsapp must be 7 to 15 digits with an optional leading +' })
  whatsapp?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsEmail()
  @MaxLength(200)
  email?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  governorate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  occupation?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  referralSource?: string | null;

  @ApiProperty({ example: 1, description: 'The version you last read. 409 VERSION_STALE if someone changed the record since.' })
  @IsInt()
  @Min(1)
  version!: number;
}

/** Query string of GET /patients. All filters are optional and combine with AND. */
export class PatientQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Part of the Arabic or English name (case-insensitive)' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ description: 'Exact national id' })
  @IsOptional()
  @Trim()
  @Matches(/^\d{14}$/, { message: 'nationalId must be exactly 14 digits' })
  nationalId?: string;

  @ApiPropertyOptional({ example: 'MRN-000001', description: 'Exact file number' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(50)
  mrn?: string;

  @ApiPropertyOptional({ description: 'Exact phone number as stored' })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'phone must be 7 to 15 digits with an optional leading +' })
  phone?: string;

  @ApiPropertyOptional({ description: 'Exact legacy identifier value (BlueSoft card, paper file number, passport ...)' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  identifier?: string;

  @ApiPropertyOptional({
    enum: PatientStatus,
    description: 'Without this filter, patients merged into another record (MERGED) are hidden. Send status=MERGED to see them.',
  })
  @IsOptional()
  @IsEnum(PatientStatus)
  status?: PatientStatus;
}

/** What the API returns for one patient. Never a raw Prisma object: `rowVersion` is exposed as `version`. */
export class PatientResponseDto {
  @ApiProperty({ example: '01a245df-5e7e-77a9-a41e-ebd5fd01e880' }) id!: string;
  @ApiProperty({ example: 'MRN-000001' }) mrn!: string;
  @ApiProperty({ example: 'سارة أحمد محمود' }) fullNameAr!: string;
  @ApiProperty({ type: String, nullable: true }) fullNameEn!: string | null;
  @ApiProperty({ type: String, nullable: true }) nationalId!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '1992-03-15', description: 'YYYY-MM-DD' }) birthDate!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Whole years today. Computed, not stored.' }) age!: number | null;
  @ApiProperty({ enum: Sex, example: 'FEMALE' }) sex!: Sex;
  @ApiProperty({ type: String, nullable: true }) nationality!: string | null;
  @ApiProperty({ type: String, nullable: true }) religion!: string | null;
  @ApiProperty({ enum: MaritalStatus, nullable: true }) maritalStatus!: MaritalStatus | null;
  @ApiProperty({ enum: BloodGroup, nullable: true }) bloodGroup!: BloodGroup | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) whatsapp!: string | null;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true }) address!: string | null;
  @ApiProperty({ type: String, nullable: true }) governorate!: string | null;
  @ApiProperty({ type: String, nullable: true }) occupation!: string | null;
  @ApiProperty({ type: String, nullable: true }) referralSource!: string | null;
  @ApiProperty({ enum: PatientStatus, example: 'ACTIVE' }) status!: PatientStatus;
  @ApiProperty({ type: String, nullable: true, description: 'Set when this record was merged into another patient' }) mergedIntoId!: string | null;
  @ApiProperty({ description: 'ISO 8601 UTC' }) createdAt!: string;
  @ApiProperty({ description: 'ISO 8601 UTC' }) updatedAt!: string;
  @ApiProperty({ example: 1, description: 'Send this back when updating, to detect edits by someone else' }) version!: number;
}

export class PatientPageDto {
  @ApiProperty({ type: [PatientResponseDto] }) items!: PatientResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
