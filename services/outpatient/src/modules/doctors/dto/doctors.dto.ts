import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ToBoolean, Trim } from '../../../common/utils/transform';

export class CreateDoctorProfileDto {
  @ApiProperty({
    format: 'uuid',
    example: '2050c0f5-8222-4471-abd5-55d1db35f01b',
    description:
      'platform.staff id (step 1 of adding a doctor). One profile per staff member. Not checked in this phase',
  })
  @IsUUID()
  staffId!: string;

  @ApiProperty({ example: 'د. سارة تجريبية' })
  @Trim()
  @IsString()
  @Length(2, 150)
  displayNameAr!: string;

  @ApiPropertyOptional({ example: 'Dr. Sara Test' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 150)
  displayNameEn?: string;

  @ApiPropertyOptional({ example: 'استشاري أمراض النساء والتوليد' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 150)
  title?: string;
}

export class UpdateDoctorProfileDto {
  @ApiPropertyOptional({ example: 'د. سارة محمود' })
  @Trim()
  @ValidateIf((o: UpdateDoctorProfileDto) => o.displayNameAr !== undefined)
  @IsString()
  @Length(2, 150)
  displayNameAr?: string;

  @ApiPropertyOptional({ nullable: true })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(2, 150)
  displayNameEn?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'أستاذ أمراض النساء' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 150)
  title?: string | null;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class DoctorProfileQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search in display names and title' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  q?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Doctors actively serving this clinic',
  })
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ type: Boolean })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class DoctorClinicResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) doctorProfileId!: string;
  @ApiProperty({ format: 'uuid' }) clinicId!: string;
  @ApiProperty() clinicNameAr!: string;
  @ApiProperty() consultationMinutes!: number;
  @ApiProperty({ nullable: true, type: String }) feeServiceId!: string | null;
  @ApiProperty({ nullable: true, type: String }) followupFeeServiceId!:
    string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty() version!: number;
}

export class DoctorProfileResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) staffId!: string;
  @ApiProperty() displayNameAr!: string;
  @ApiProperty({ nullable: true, type: String }) displayNameEn!: string | null;
  @ApiProperty({ nullable: true, type: String }) title!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ nullable: true, type: String }) deactivatedAt!: string | null;
  @ApiProperty({ type: [DoctorClinicResponseDto] })
  clinics!: DoctorClinicResponseDto[];
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class DoctorProfilePageDto {
  @ApiProperty({ type: [DoctorProfileResponseDto] })
  items!: DoctorProfileResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class AssignClinicDto {
  @ApiProperty({ format: 'uuid', description: 'An active clinic' })
  @IsUUID()
  clinicId!: string;

  @ApiPropertyOptional({
    example: 15,
    minimum: 5,
    maximum: 240,
    description: "Default: the clinic's default slot length",
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  consultationMinutes?: number;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'billing.service_catalog id of the consultation fee',
  })
  @IsOptional()
  @IsUUID()
  feeServiceId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'billing.service_catalog id of the follow-up fee',
  })
  @IsOptional()
  @IsUUID()
  followupFeeServiceId?: string;
}

export class UpdateDoctorClinicDto {
  @ApiPropertyOptional({
    example: 20,
    description:
      'New length for future generated slots of extra sessions; weekly sessions keep their own slot length',
  })
  @ValidateIf((o: UpdateDoctorClinicDto) => o.consultationMinutes !== undefined)
  @IsInt()
  @Min(5)
  @Max(240)
  consultationMinutes?: number;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  feeServiceId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  followupFeeServiceId?: string | null;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}
