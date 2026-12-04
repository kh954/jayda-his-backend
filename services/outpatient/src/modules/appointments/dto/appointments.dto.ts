import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { DATE_REGEX } from '../../../common/utils/clock';
import { PHONE_REGEX, Trim } from '../../../common/utils/transform';
import {
  AppointmentEventType,
  AppointmentSource,
  AppointmentStatus,
  QueuePriority,
  QueueState,
} from '../../../generated/prisma/client';

export class BookAppointmentDto {
  @ApiProperty({
    format: 'uuid',
    description: 'A free slot from GET /slots?available=true',
  })
  @IsUUID()
  slotId!: string;

  @ApiProperty({ format: 'uuid', description: 'An active appointment type' })
  @IsUUID()
  typeId!: string;

  @ApiProperty({
    format: 'uuid',
    example: 'a98178fc-ad5b-4730-a795-a2c3b4e039a7',
    description:
      'access.patient id (found or quick-registered in patient-access; not checked in this phase)',
  })
  @IsUUID()
  patientId!: string;

  @ApiProperty({
    example: 'مريضة تجريبية ٤',
    description: 'Snapshot for lists and the slip',
  })
  @Trim()
  @IsString()
  @Length(2, 150)
  patientName!: string;

  @ApiPropertyOptional({
    example: '+201000000004',
    description: 'Snapshot, used for reminders',
  })
  @Trim()
  @IsOptional()
  @Matches(PHONE_REGEX, {
    message: 'patientPhone must be 7 to 15 digits with an optional leading +',
  })
  patientPhone?: string;

  @ApiProperty({
    enum: AppointmentSource,
    example: AppointmentSource.RECEPTION,
  })
  @IsEnum(AppointmentSource)
  source!: AppointmentSource;

  @ApiPropertyOptional({ example: 'First visit, referred by Dr. Ahmed' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  notes?: string;

  @ApiPropertyOptional({
    default: false,
    description: `Book even when the slot is full (needs outpatient.appointment.overbook, within the session's maxOverbook)`,
  })
  @IsOptional()
  @IsBoolean()
  overbook?: boolean;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'fertility.ivf_cycle id, for monitoring scans booked at reception',
  })
  @IsOptional()
  @IsUUID()
  ivfCycleId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'fertility.ivf_stage id (needs ivfCycleId)',
  })
  @IsOptional()
  @IsUUID()
  ivfStageId?: string;
}

export class RescheduleDto {
  @ApiProperty({ format: 'uuid', description: 'The new free slot' })
  @IsUUID()
  newSlotId!: string;

  @ApiProperty({ example: 'Patient asked for a later day' })
  @Trim()
  @IsString()
  @Length(3, 300)
  reason!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  overbook?: boolean;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class CancelAppointmentDto {
  @ApiProperty({ example: 'Patient called to cancel' })
  @Trim()
  @IsString()
  @Length(3, 300)
  reason!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class CheckInDto {
  @ApiPropertyOptional({ enum: QueuePriority, default: QueuePriority.NORMAL })
  @IsOptional()
  @IsEnum(QueuePriority)
  priority?: QueuePriority;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class MarkNoShowsDto {
  @ApiPropertyOptional({
    example: '2026-12-04',
    description: 'Local date, default today. Not in the future',
  })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'date must be YYYY-MM-DD' })
  date?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clinicId?: string;
}

export class AppointmentQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: "The patient's appointments",
  })
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ enum: AppointmentStatus })
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;

  @ApiPropertyOptional({ enum: AppointmentSource })
  @IsOptional()
  @IsEnum(AppointmentSource)
  source?: AppointmentSource;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Local date' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Local date' })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Linked IVF cycle' })
  @IsOptional()
  @IsUUID()
  ivfCycleId?: string;
}

export class AppointmentEventDto {
  @ApiProperty({ enum: AppointmentEventType }) event!: AppointmentEventType;
  @ApiProperty() at!: string;
  @ApiProperty({ format: 'uuid' }) by!: string;
  @ApiProperty({ nullable: true, type: Object }) details!: unknown;
}

export class AppointmentResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) patientId!: string;
  @ApiProperty() patientName!: string;
  @ApiProperty({ nullable: true, type: String }) patientPhone!: string | null;
  @ApiProperty({ format: 'uuid' }) clinicId!: string;
  @ApiProperty() clinicNameAr!: string;
  @ApiProperty({ format: 'uuid' }) doctorProfileId!: string;
  @ApiProperty() doctorNameAr!: string;
  @ApiProperty({ format: 'uuid' }) typeId!: string;
  @ApiProperty() typeCode!: string;
  @ApiProperty() typeNameAr!: string;
  @ApiProperty({ format: 'uuid' }) slotId!: string;
  @ApiProperty() startsAt!: string;
  @ApiProperty() endsAt!: string;
  @ApiProperty({ example: '2026-12-07' }) localDate!: string;
  @ApiProperty({ example: '09:15' }) localTime!: string;
  @ApiProperty({ enum: AppointmentStatus }) status!: AppointmentStatus;
  @ApiProperty() overbooked!: boolean;
  @ApiProperty({ enum: AppointmentSource }) source!: AppointmentSource;
  @ApiProperty({ format: 'uuid' }) bookedBy!: string;
  @ApiProperty() bookedAt!: string;
  @ApiProperty({ nullable: true, type: String }) cancelReason!: string | null;
  @ApiProperty({ nullable: true, type: String }) rescheduledFrom!:
    string | null;
  @ApiProperty({ nullable: true, type: String }) ivfCycleId!: string | null;
  @ApiProperty({ nullable: true, type: String }) ivfStageId!: string | null;
  @ApiProperty({ nullable: true, type: String }) notes!: string | null;
  @ApiProperty({ nullable: true, type: Number, description: 'After check-in' })
  queueNo!: number | null;
  @ApiProperty({ nullable: true, enum: QueueState })
  queueState!: QueueState | null;
  @ApiProperty() version!: number;
  @ApiPropertyOptional({
    type: [AppointmentEventDto],
    description: 'Only on GET /appointments/{id}',
  })
  events?: AppointmentEventDto[];
}

export class AppointmentPageDto {
  @ApiProperty({ type: [AppointmentResponseDto] })
  items!: AppointmentResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class WaitlistMatchDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() patientName!: string;
  @ApiProperty({ nullable: true, type: String }) patientPhone!: string | null;
  @ApiProperty() desiredFrom!: string;
  @ApiProperty() desiredTo!: string;
}

export class CancelResultDto {
  @ApiProperty({ type: AppointmentResponseDto })
  appointment!: AppointmentResponseDto;
  @ApiProperty({
    type: [WaitlistMatchDto],
    description:
      'Waitlisted patients who wanted this freed time (offer them the slot)',
  })
  waitlistMatches!: WaitlistMatchDto[];
}

export class MarkNoShowsResultDto {
  @ApiProperty() marked!: number;
  @ApiProperty({ type: [String] }) appointmentIds!: string[];
}

export class SlipDto {
  @ApiProperty({ example: 'APPOINTMENT_SLIP' }) templateCode!: string;
  @ApiProperty({ example: 'AR' }) locale!: string;
  @ApiProperty({ example: 'appointment' }) subjectType!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty({
    type: Object,
    example: {
      clinicName: 'عيادة النساء',
      doctorName: 'د. سارة',
      date: '2026-12-07',
      time: '09:15',
      queueNo: '-',
    },
  })
  data!: Record<string, string>;
}
