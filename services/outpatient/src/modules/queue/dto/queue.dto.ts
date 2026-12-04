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
import { ToBoolean, Trim } from '../../../common/utils/transform';
import {
  AppointmentStatus,
  QueuePriority,
  QueueState,
} from '../../../generated/prisma/client';

export class WalkInDto {
  @ApiProperty({
    format: 'uuid',
    example: 'a98178fc-ad5b-4730-a795-a2c3b4e039a7',
    description: 'access.patient id (not checked in this phase)',
  })
  @IsUUID()
  patientId!: string;

  @ApiProperty({ example: 'مريضة تجريبية ٤' })
  @Trim()
  @IsString()
  @Length(2, 150)
  patientName!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  clinicId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'An active doctor serving this clinic',
  })
  @IsUUID()
  doctorProfileId!: string;

  @ApiPropertyOptional({ enum: QueuePriority, default: QueuePriority.NORMAL })
  @IsOptional()
  @IsEnum(QueuePriority)
  priority?: QueuePriority;
}

export class QueueQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiPropertyOptional({
    example: '2026-12-04',
    description: 'Local date, default today',
  })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'date must be YYYY-MM-DD' })
  date?: string;

  @ApiPropertyOptional({ enum: QueueState })
  @IsOptional()
  @IsEnum(QueueState)
  state?: QueueState;
}

export class DayListQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The day’s list per clinic (reception)',
  })
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: "The doctor's daily list",
  })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiPropertyOptional({
    example: '2026-12-04',
    description: 'Local date, default today',
  })
  @IsOptional()
  @Matches(DATE_REGEX, { message: 'date must be YYYY-MM-DD' })
  date?: string;

  @ApiPropertyOptional({ type: Boolean, default: false })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  includeCancelled?: boolean;
}

export class DisplayQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  clinicId!: string;
}

export class QueueVersionDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class LeaveQueueDto {
  @ApiProperty({ example: 'Patient left before being seen' })
  @Trim()
  @IsString()
  @Length(3, 300)
  reason!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class PriorityDto {
  @ApiProperty({ enum: QueuePriority, example: QueuePriority.URGENT })
  @IsEnum(QueuePriority)
  priority!: QueuePriority;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class QueueEntryResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Empty for a walk-in',
  })
  appointmentId!: string | null;
  @ApiProperty() walkIn!: boolean;
  @ApiProperty({ format: 'uuid' }) patientId!: string;
  @ApiProperty() patientName!: string;
  @ApiProperty({ format: 'uuid' }) clinicId!: string;
  @ApiProperty() clinicNameAr!: string;
  @ApiProperty({ format: 'uuid' }) doctorProfileId!: string;
  @ApiProperty() doctorNameAr!: string;
  @ApiProperty() queueDate!: string;
  @ApiProperty() queueNo!: number;
  @ApiProperty({ enum: QueuePriority }) priority!: QueuePriority;
  @ApiProperty({ enum: QueueState }) state!: QueueState;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Booked time, local',
  })
  appointmentTime!: string | null;
  @ApiProperty() checkedInAt!: string;
  @ApiProperty({ nullable: true, type: String }) calledAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) startedAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) completedAt!: string | null;
  @ApiProperty({
    description:
      'Minutes from check-in to the start of the consultation (or until now)',
  })
  waitedMinutes!: number;
  @ApiProperty({ nullable: true, type: String }) leftReason!: string | null;
  @ApiProperty() version!: number;
}

export class QueuePageDto {
  @ApiProperty({ type: [QueueEntryResponseDto] })
  items!: QueueEntryResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class DayListRowDto {
  @ApiProperty({ enum: ['APPOINTMENT', 'WALK_IN'] }) kind!:
    'APPOINTMENT' | 'WALK_IN';
  @ApiProperty({
    example: '09:15',
    description: 'Booked time, or arrival time for a walk-in',
  })
  time!: string;
  @ApiProperty({ format: 'uuid' }) patientId!: string;
  @ApiProperty() patientName!: string;
  @ApiProperty({ nullable: true, type: String }) appointmentId!: string | null;
  @ApiProperty({ nullable: true, enum: AppointmentStatus })
  appointmentStatus!: AppointmentStatus | null;
  @ApiProperty({ nullable: true, type: String }) typeCode!: string | null;
  @ApiProperty({ format: 'uuid' }) doctorProfileId!: string;
  @ApiProperty() doctorNameAr!: string;
  @ApiProperty({ nullable: true, type: String }) queueEntryId!: string | null;
  @ApiProperty({ nullable: true, type: Number }) queueNo!: number | null;
  @ApiProperty({ nullable: true, enum: QueueState })
  queueState!: QueueState | null;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Version of the queue entry (for call / start / complete)',
  })
  queueVersion!: number | null;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Version of the appointment (for check-in / cancel)',
  })
  appointmentVersion!: number | null;
}

export class DayListDto {
  @ApiProperty() date!: string;
  @ApiProperty({ type: [DayListRowDto] }) rows!: DayListRowDto[];
  @ApiProperty({
    type: Object,
    example: {
      booked: 10,
      arrived: 3,
      inConsultation: 1,
      completed: 4,
      noShow: 1,
      cancelled: 1,
      walkIns: 2,
    },
  })
  counts!: Record<string, number>;
}

export class DisplayItemDto {
  @ApiProperty() queueNo!: number;
  @ApiProperty() doctorNameAr!: string;
  @ApiProperty({ enum: QueueState }) state!: QueueState;
}

export class QueueDisplayDto {
  @ApiProperty() clinicNameAr!: string;
  @ApiProperty({
    type: [DisplayItemDto],
    description: 'Being called or in consultation now',
  })
  now!: DisplayItemDto[];
  @ApiProperty({
    type: [DisplayItemDto],
    description: 'The next waiting numbers (no names on the public screen)',
  })
  next!: DisplayItemDto[];
  @ApiProperty() updatedAt!: string;
}
