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
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { DATE_REGEX, TIME_REGEX } from '../../../common/utils/clock';
import { ToBoolean, Trim } from '../../../common/utils/transform';
import {
  ScheduleExceptionKind,
  SlotStatus,
} from '../../../generated/prisma/client';

const date = (field: string) =>
  Matches(DATE_REGEX, { message: `${field} must be a date in YYYY-MM-DD` });
const time = (field: string) =>
  Matches(TIME_REGEX, {
    message: `${field} must be a time in HH:mm (24 hours)`,
  });

// ---------------- weekly sessions ----------------

export class CreateScheduleTemplateDto {
  @ApiProperty({
    example: 7,
    minimum: 1,
    maximum: 7,
    description:
      'ISO weekday: 1 Monday, 2 Tuesday, 3 Wednesday, 4 Thursday, 5 Friday, 6 Saturday, 7 Sunday',
  })
  @IsInt()
  @Min(1)
  @Max(7)
  weekday!: number;

  @ApiProperty({ example: '09:00', description: 'Hospital local time (HH:mm)' })
  @time('startTime')
  startTime!: string;

  @ApiProperty({
    example: '13:00',
    description: 'Hospital local time, after startTime',
  })
  @time('endTime')
  endTime!: string;

  @ApiPropertyOptional({
    example: 15,
    minimum: 5,
    maximum: 240,
    description: "Default: the doctor's consultation length at this clinic",
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(240)
  slotMinutes?: number;

  @ApiPropertyOptional({
    example: 2,
    minimum: 0,
    maximum: 50,
    default: 0,
    description: 'Extra patients allowed beyond the slots in one session',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  maxOverbook?: number;

  @ApiProperty({ example: '2026-12-05' })
  @date('validFrom')
  validFrom!: string;

  @ApiPropertyOptional({ example: '2027-06-30', description: 'Empty = no end' })
  @IsOptional()
  @date('validTo')
  validTo?: string;
}

export class UpdateScheduleTemplateDto {
  @ApiPropertyOptional({
    example: '2027-03-31',
    nullable: true,
    description:
      'End the weekly session (null = no end). Future free slots after it are closed',
  })
  @IsOptional()
  @date('validTo')
  validTo?: string | null;

  @ApiPropertyOptional({ example: 3 })
  @ValidateIf((o: UpdateScheduleTemplateDto) => o.maxOverbook !== undefined)
  @IsInt()
  @Min(0)
  @Max(50)
  maxOverbook?: number;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ScheduleTemplateQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  doctorClinicId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @ApiPropertyOptional({
    example: '2026-12-10',
    description: 'Only sessions valid on this date',
  })
  @IsOptional()
  @date('activeOn')
  activeOn?: string;
}

export class SlotChangesDto {
  @ApiProperty({ description: 'New slots created' }) created!: number;
  @ApiProperty({ description: 'Slots the schedule had closed, opened again' })
  reopened!: number;
  @ApiProperty({
    description: 'Free slots closed because the schedule no longer has them',
  })
  blocked!: number;
  @ApiProperty({
    description:
      'Booked appointments outside the schedule now (move or cancel them)',
    type: 'array',
    items: { type: 'object' },
  })
  conflicts!: {
    appointmentId: string;
    startsAt: string;
    patientName: string;
  }[];
}

export class ScheduleTemplateResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) doctorClinicId!: string;
  @ApiProperty({ format: 'uuid' }) doctorProfileId!: string;
  @ApiProperty({ format: 'uuid' }) clinicId!: string;
  @ApiProperty() weekday!: number;
  @ApiProperty({ example: '09:00' }) startTime!: string;
  @ApiProperty({ example: '13:00' }) endTime!: string;
  @ApiProperty() slotMinutes!: number;
  @ApiProperty() maxOverbook!: number;
  @ApiProperty() validFrom!: string;
  @ApiProperty({ nullable: true, type: String }) validTo!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() version!: number;
  @ApiPropertyOptional({
    type: SlotChangesDto,
    description: 'Only on create / update: what happened to the slots',
  })
  slots?: SlotChangesDto;
}

export class ScheduleTemplatePageDto {
  @ApiProperty({ type: [ScheduleTemplateResponseDto] })
  items!: ScheduleTemplateResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- exceptions ----------------

export class CreateScheduleExceptionDto {
  @ApiProperty({
    enum: ScheduleExceptionKind,
    example: ScheduleExceptionKind.LEAVE,
  })
  @IsEnum(ScheduleExceptionKind)
  kind!: ScheduleExceptionKind;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Required for LEAVE. Empty for HOLIDAY or CLOSURE = every doctor. EXTRA_SESSION takes it from doctorClinicId',
  })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiProperty({ example: '2026-12-20' })
  @date('dateFrom')
  dateFrom!: string;

  @ApiProperty({ example: '2026-12-24' })
  @date('dateTo')
  dateTo!: string;

  @ApiProperty({ example: 'Annual leave' })
  @Trim()
  @IsString()
  @Length(3, 300)
  reason!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'EXTRA_SESSION only: which doctor clinic',
  })
  @IsOptional()
  @IsUUID()
  doctorClinicId?: string;

  @ApiPropertyOptional({ example: '17:00', description: 'EXTRA_SESSION only' })
  @IsOptional()
  @time('startTime')
  startTime?: string;

  @ApiPropertyOptional({ example: '20:00', description: 'EXTRA_SESSION only' })
  @IsOptional()
  @time('endTime')
  endTime?: string;
}

export class ScheduleExceptionQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Exceptions of this doctor, plus hospital-wide ones',
  })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiPropertyOptional({ enum: ScheduleExceptionKind })
  @IsOptional()
  @IsEnum(ScheduleExceptionKind)
  kind?: ScheduleExceptionKind;

  @ApiPropertyOptional({
    example: '2026-12-01',
    description: 'Exceptions ending on or after this date',
  })
  @IsOptional()
  @date('from')
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-31',
    description: 'Exceptions starting on or before this date',
  })
  @IsOptional()
  @date('to')
  to?: string;

  @ApiPropertyOptional({ type: Boolean })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class ScheduleExceptionResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ScheduleExceptionKind }) kind!: ScheduleExceptionKind;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Empty = every doctor',
  })
  doctorProfileId!: string | null;
  @ApiProperty() dateFrom!: string;
  @ApiProperty() dateTo!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ nullable: true, type: String }) doctorClinicId!: string | null;
  @ApiProperty({ nullable: true, type: String }) startTime!: string | null;
  @ApiProperty({ nullable: true, type: String }) endTime!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty() version!: number;
  @ApiPropertyOptional({ type: SlotChangesDto }) slots?: SlotChangesDto;
}

export class ScheduleExceptionPageDto {
  @ApiProperty({ type: [ScheduleExceptionResponseDto] })
  items!: ScheduleExceptionResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- slots ----------------

export class GenerateSlotsDto {
  @ApiPropertyOptional({
    example: '2026-12-05',
    description: 'Default today (past slots are never touched)',
  })
  @IsOptional()
  @date('from')
  from?: string;

  @ApiPropertyOptional({
    example: '2027-01-15',
    description: 'Default today + SLOT_HORIZON_WEEKS (6). At most 26 weeks',
  })
  @IsOptional()
  @date('to')
  to?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only this doctor clinic (default all)',
  })
  @IsOptional()
  @IsUUID()
  doctorClinicId?: string;
}

export class SlotQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  doctorClinicId?: string;

  @ApiPropertyOptional({
    example: '2026-12-07',
    description: 'Local date, default today',
  })
  @IsOptional()
  @date('from')
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-13',
    description: 'Local date, default from + 6 days (a week). At most 31 days',
  })
  @IsOptional()
  @date('to')
  to?: string;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'true = only slots that can be booked now (the free-slot calendar)',
  })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  available?: boolean;

  @ApiPropertyOptional({ enum: SlotStatus })
  @IsOptional()
  @IsEnum(SlotStatus)
  status?: SlotStatus;
}

export class HoldSlotDto {
  @ApiPropertyOptional({
    example: 10,
    minimum: 1,
    maximum: 60,
    description: 'Default SLOT_HOLD_MINUTES (10)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  minutes?: number;
}

export class BlockSlotDto {
  @ApiProperty({ example: 'Doctor in an emergency operation' })
  @Trim()
  @IsString()
  @Length(3, 300)
  reason!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class SlotResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) doctorClinicId!: string;
  @ApiProperty({ format: 'uuid' }) doctorProfileId!: string;
  @ApiProperty() doctorNameAr!: string;
  @ApiProperty({ format: 'uuid' }) clinicId!: string;
  @ApiProperty() clinicNameAr!: string;
  @ApiProperty() startsAt!: string;
  @ApiProperty() endsAt!: string;
  @ApiProperty({ example: '2026-12-07', description: 'Hospital local date' })
  localDate!: string;
  @ApiProperty({ example: '09:15', description: 'Hospital local time' })
  localTime!: string;
  @ApiProperty() capacity!: number;
  @ApiProperty({
    description: 'Appointments using the slot (cancelled ones excluded)',
  })
  booked!: number;
  @ApiProperty({
    enum: SlotStatus,
    description: 'An expired hold shows as OPEN',
  })
  status!: SlotStatus;
  @ApiProperty({
    description: 'Can be booked right now (future, free, everything active)',
  })
  available!: boolean;
  @ApiProperty({ nullable: true, type: String }) heldBy!: string | null;
  @ApiProperty({ nullable: true, type: String }) heldUntil!: string | null;
  @ApiProperty({ nullable: true, type: String }) blockReason!: string | null;
  @ApiProperty() version!: number;
}

export class SlotPageDto {
  @ApiProperty({ type: [SlotResponseDto] }) items!: SlotResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}
