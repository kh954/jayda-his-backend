import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { Trim } from '../../../common/utils/transform';
import { PayerType, VisitStatus, VisitType } from '../../../generated/prisma/client';

export class CreateVisitDto {
  @ApiProperty()
  @IsUUID()
  patientId!: string;

  @ApiProperty({ enum: VisitType })
  @IsEnum(VisitType)
  visitType!: VisitType;

  @ApiPropertyOptional({ description: 'outpatient.specialty (soft reference, not checked in this phase)' })
  @IsOptional()
  @IsUUID()
  specialtyId?: string;

  @ApiPropertyOptional({ description: 'platform.staff (soft reference)' })
  @IsOptional()
  @IsUUID()
  attendingStaffId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  referringDoctor?: string;

  @ApiPropertyOptional({ enum: PayerType, default: 'CASH' })
  @IsOptional()
  @IsEnum(PayerType)
  payerType?: PayerType;

  @ApiPropertyOptional({ description: 'billing contract (soft reference)' })
  @IsOptional()
  @IsUUID()
  payerContractId?: string;

  @ApiPropertyOptional({ description: 'billing price tier (soft reference)' })
  @IsOptional()
  @IsUUID()
  priceTierId?: string;

  @ApiPropertyOptional({ description: 'outpatient.appointment (soft reference). One visit per appointment.' })
  @IsOptional()
  @IsUUID()
  appointmentId?: string;

  @ApiPropertyOptional({ description: 'fertility.ivf_cycle (soft reference). Not together with pregnancyEpisodeId.' })
  @IsOptional()
  @IsUUID()
  ivfCycleId?: string;

  @ApiPropertyOptional({ description: 'clinical.pregnancy_episode (soft reference). Not together with ivfCycleId.' })
  @IsOptional()
  @IsUUID()
  pregnancyEpisodeId?: string;

  @ApiPropertyOptional({ description: 'The visit number in the old BlueSoft system, if any' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  legacyVisitCode?: string;
}

export class VisitQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ enum: VisitStatus })
  @IsOptional()
  @IsEnum(VisitStatus)
  status?: VisitStatus;

  @ApiPropertyOptional({ enum: VisitType })
  @IsOptional()
  @IsEnum(VisitType)
  visitType?: VisitType;
}

export class VisitResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() patientId!: string;
  @ApiProperty({ enum: VisitType }) visitType!: VisitType;
  @ApiProperty({ type: String, nullable: true }) specialtyId!: string | null;
  @ApiProperty({ type: String, nullable: true }) attendingStaffId!: string | null;
  @ApiProperty({ type: String, nullable: true }) referringDoctor!: string | null;
  @ApiProperty({ enum: PayerType }) payerType!: PayerType;
  @ApiProperty({ type: String, nullable: true }) payerContractId!: string | null;
  @ApiProperty({ type: String, nullable: true }) priceTierId!: string | null;
  @ApiProperty({ type: String, nullable: true }) appointmentId!: string | null;
  @ApiProperty({ type: String, nullable: true }) ivfCycleId!: string | null;
  @ApiProperty({ type: String, nullable: true }) pregnancyEpisodeId!: string | null;
  @ApiProperty({ type: String, nullable: true }) legacyVisitCode!: string | null;
  @ApiProperty({ enum: VisitStatus }) status!: VisitStatus;
  @ApiProperty() openedAt!: string;
  @ApiProperty({ type: String, nullable: true }) closedAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class VisitPageDto {
  @ApiProperty({ type: [VisitResponseDto] }) items!: VisitResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
