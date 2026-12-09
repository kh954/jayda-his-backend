import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { Trim } from '../../../common/utils/transform';
import { StayStatus } from '../../../generated/prisma/client';

const VERSION = { example: 1, description: 'The version you last read (409 VERSION_STALE if it changed)' };

export class CompanionDto {
  @ApiProperty({ example: 'مرافقة' })
  @Trim()
  @IsString()
  @Length(1, 200)
  fullName!: string;

  @ApiPropertyOptional({ example: '28501010100123' })
  @IsOptional()
  @Trim()
  @Matches(/^\d{14}$/, { message: 'nationalId must be exactly 14 digits' })
  nationalId?: string;

  @ApiPropertyOptional({ example: 'mother', description: 'Free text: the PDF lists `relation` without values' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  relation?: string;
}

export class CreateStayDto {
  @ApiPropertyOptional({ example: 'Planned cesarean section' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  admissionReason?: string;

  @ApiPropertyOptional({ description: 'billing package (soft reference)' })
  @IsOptional()
  @IsUUID()
  packageId?: string;

  @ApiPropertyOptional({ example: '2026-12-08T10:00:00Z' })
  @IsOptional()
  @IsDateString()
  expectedDischargeAt?: string;

  @ApiPropertyOptional({ type: [CompanionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CompanionDto)
  companions?: CompanionDto[];
}

export class AdmitStayDto {
  @ApiProperty({ description: 'The bed to put the patient in. It must be VACANT.' })
  @IsUUID()
  bedId!: string;

  @ApiProperty(VERSION)
  @IsInt()
  @Min(1)
  version!: number;
}

export class TransferStayDto {
  @ApiProperty({ description: 'The new bed. It must be VACANT.' })
  @IsUUID()
  bedId!: string;

  @ApiPropertyOptional({ example: 'Upgrade to a suite' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  reason?: string;

  @ApiProperty(VERSION)
  @IsInt()
  @Min(1)
  version!: number;
}

export class ClinicalDischargeDto {
  @ApiPropertyOptional({ example: 'Stable', description: 'Free text: the PDF lists `discharge_condition` without values' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  dischargeCondition?: string;

  @ApiProperty(VERSION)
  @IsInt()
  @Min(1)
  version!: number;
}

export class StayQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: StayStatus })
  @IsOptional()
  @IsEnum(StayStatus)
  status?: StayStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  visitId?: string;

  @ApiPropertyOptional({ description: 'Stays of this patient' })
  @IsOptional()
  @IsUUID()
  patientId?: string;
}

export class CompanionResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ type: String, nullable: true }) nationalId!: string | null;
  @ApiProperty({ type: String, nullable: true }) relation!: string | null;
}

export class CurrentBedDto {
  @ApiProperty() bedId!: string;
  @ApiProperty() bedCode!: string;
  @ApiProperty() roomId!: string;
  @ApiProperty() roomCode!: string;
}

export class StayResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() visitId!: string;
  @ApiProperty() patientId!: string;
  @ApiProperty({ enum: StayStatus }) status!: StayStatus;
  @ApiProperty({ type: String, nullable: true }) admissionReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) packageId!: string | null;
  @ApiProperty({ type: String, nullable: true }) admittedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) expectedDischargeAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) clinicalDischargeAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) financialClearAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) departedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) dischargeCondition!: string | null;
  @ApiProperty({ type: CurrentBedDto, nullable: true, description: 'The bed the patient is in now' }) currentBed!: CurrentBedDto | null;
  @ApiProperty({ type: [String], description: 'What still blocks a departure: CLINICAL_DISCHARGE and/or FINANCIAL_CLEARANCE (empty when none, or when the stay is not admitted)', example: ['FINANCIAL_CLEARANCE'] })
  departureBlockers!: string[];
  @ApiProperty({ type: [CompanionResponseDto] }) companions!: CompanionResponseDto[];
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class StayPageDto {
  @ApiProperty({ type: [StayResponseDto] }) items!: StayResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class BedAssignmentResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() stayId!: string;
  @ApiProperty() bedId!: string;
  @ApiProperty() bedCode!: string;
  @ApiProperty() roomCode!: string;
  @ApiProperty() fromTs!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Empty while the patient is still in this bed' }) toTs!: string | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
}
