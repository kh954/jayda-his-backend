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
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { DATE_REGEX } from '../../../common/utils/clock';
import { PHONE_REGEX, Trim } from '../../../common/utils/transform';
import {
  AppointmentSource,
  ReminderChannel,
  WaitlistStatus,
} from '../../../generated/prisma/client';

const date = (f: string) =>
  Matches(DATE_REGEX, { message: `${f} must be a date in YYYY-MM-DD` });

export class CreateWaitlistDto {
  @ApiProperty({
    format: 'uuid',
    example: '4069513b-a2f6-4ac2-bca6-1f1c7a61e93e',
  })
  @IsUUID()
  patientId!: string;

  @ApiProperty({ example: 'مريضة تجريبية ١' })
  @Trim()
  @IsString()
  @Length(2, 150)
  patientName!: string;

  @ApiPropertyOptional({ example: '+201000000001' })
  @Trim()
  @IsOptional()
  @Matches(PHONE_REGEX, {
    message: 'patientPhone must be 7 to 15 digits with an optional leading +',
  })
  patientPhone?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  clinicId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Empty = any doctor of the clinic',
  })
  @IsOptional()
  @IsUUID()
  doctorProfileId?: string;

  @ApiProperty({
    example: '2026-12-07',
    description: 'Earliest wanted day (not before today)',
  })
  @date('desiredFrom')
  desiredFrom!: string;

  @ApiProperty({
    example: '2026-12-11',
    description: 'Latest wanted day (at most 90 days after desiredFrom)',
  })
  @date('desiredTo')
  desiredTo!: string;

  @ApiPropertyOptional({ example: 'Prefers mornings' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  notes?: string;
}

export class WaitlistQueryDto extends PaginationQueryDto {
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
  patientId?: string;

  @ApiPropertyOptional({
    enum: WaitlistStatus,
    description: 'EXPIRED = still waiting but the wanted days have passed',
  })
  @IsOptional()
  @IsEnum(WaitlistStatus)
  status?: WaitlistStatus;
}

export class BookFromWaitlistDto {
  @ApiProperty({
    format: 'uuid',
    description: 'A free slot inside the wanted days (see matching-slots)',
  })
  @IsUUID()
  slotId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Appointment type, e.g. follow-up',
  })
  @IsUUID()
  typeId!: string;

  @ApiPropertyOptional({
    enum: [AppointmentSource.RECEPTION, AppointmentSource.PHONE],
    default: AppointmentSource.PHONE,
  })
  @IsOptional()
  @IsEnum(AppointmentSource)
  source?: AppointmentSource;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  overbook?: boolean;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class FollowUpDto {
  @ApiProperty({
    example: 14,
    minimum: 1,
    maximum: 365,
    description: 'See the patient again in this many days',
  })
  @IsInt()
  @Min(1)
  @Max(365)
  afterDays!: number;

  @ApiPropertyOptional({
    example: 7,
    minimum: 1,
    maximum: 60,
    default: 7,
    description: 'How many days the window lasts',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  windowDays?: number;

  @ApiPropertyOptional({ example: 'Review the scan results' })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  notes?: string;
}

export class WaitlistResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) patientId!: string;
  @ApiProperty() patientName!: string;
  @ApiProperty({ nullable: true, type: String }) patientPhone!: string | null;
  @ApiProperty({ format: 'uuid' }) clinicId!: string;
  @ApiProperty() clinicNameAr!: string;
  @ApiProperty({ nullable: true, type: String }) doctorProfileId!:
    string | null;
  @ApiProperty({ nullable: true, type: String }) doctorNameAr!: string | null;
  @ApiProperty() desiredFrom!: string;
  @ApiProperty() desiredTo!: string;
  @ApiProperty({
    enum: WaitlistStatus,
    description: 'WAITING past desiredTo shows as EXPIRED',
  })
  status!: WaitlistStatus;
  @ApiProperty({ nullable: true, type: String }) notes!: string | null;
  @ApiProperty({ nullable: true, type: String }) appointmentId!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() version!: number;
}

export class WaitlistPageDto {
  @ApiProperty({ type: [WaitlistResponseDto] }) items!: WaitlistResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- reminder rules ----------------

export class CreateReminderRuleDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  clinicId!: string;

  @ApiProperty({ example: 24, minimum: 1, maximum: 168 })
  @IsInt()
  @Min(1)
  @Max(168)
  hoursBefore!: number;

  @ApiProperty({ enum: ReminderChannel, example: ReminderChannel.SMS })
  @IsEnum(ReminderChannel)
  channel!: ReminderChannel;
}

export class UpdateReminderRuleDto {
  @ApiPropertyOptional({ example: 48 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(168)
  hoursBefore?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ReminderRuleQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clinicId?: string;
}

export class ReminderRuleResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) clinicId!: string;
  @ApiProperty() hoursBefore!: number;
  @ApiProperty({ enum: ReminderChannel }) channel!: ReminderChannel;
  @ApiProperty() active!: boolean;
  @ApiProperty() version!: number;
}

export class ReminderRulePageDto {
  @ApiProperty({ type: [ReminderRuleResponseDto] })
  items!: ReminderRuleResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class DueRemindersQueryDto {
  @ApiPropertyOptional({
    example: '2026-12-05T06:00:00.000Z',
    description: 'Send time from (default now)',
  })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-05T07:00:00.000Z',
    description: 'Send time to (default from + 1 hour, at most 7 days)',
  })
  @IsOptional()
  @IsString()
  to?: string;
}

export class DueReminderDto {
  @ApiProperty({ format: 'uuid' }) appointmentId!: string;
  @ApiProperty({ format: 'uuid' }) ruleId!: string;
  @ApiProperty({ enum: ReminderChannel }) channel!: ReminderChannel;
  @ApiProperty() sendAt!: string;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'NO_PHONE when the appointment has no phone (not sendable)',
  })
  skipped!: string | null;
  @ApiProperty({
    type: Object,
    description:
      'Body for platform-service POST /api/v1/platform/notifications (only time and clinic: no clinical details). SMS uses template APPOINTMENT_REMINDER, WhatsApp APPOINTMENT_REMINDER_WHATSAPP',
    example: {
      templateCode: 'APPOINTMENT_REMINDER',
      recipientType: 'PATIENT',
      recipientId: 'a98178fc-ad5b-4730-a795-a2c3b4e039a7',
      recipientAddress: '+201000000004',
      locale: 'AR',
      params: { clinicName: 'عيادة النساء', date: '2026-12-07', time: '09:15' },
      scheduledFor: '2026-12-06T07:15:00.000Z',
      requestedByService: 'outpatient',
    },
  })
  notification!: Record<string, unknown>;
}
