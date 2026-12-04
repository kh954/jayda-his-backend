import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsObject,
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
import { PHONE_REGEX, ToBoolean, Trim } from '../../../common/utils/transform';
import {
  DeliveryOutcome,
  DocumentLocale,
  NotificationChannel,
  NotificationStatus,
  RecipientType,
} from '../../../generated/prisma/client';

export const NOTIFICATION_CODE_REGEX = /^[A-Z][A-Z0-9_]{1,59}$/;
export const PARAM_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

// ---------------- templates ----------------

export class CreateNotificationTemplateDto {
  @ApiProperty({
    example: 'APPOINTMENT_REMINDER',
    description: 'UPPER_SNAKE, unique',
  })
  @Matches(NOTIFICATION_CODE_REGEX, {
    message: 'code must be UPPER_SNAKE (2 to 60 characters)',
  })
  code!: string;

  @ApiProperty({ enum: NotificationChannel, example: NotificationChannel.SMS })
  @IsEnum(NotificationChannel)
  channel!: NotificationChannel;

  @ApiProperty({
    example:
      'تذكير: موعدك في {{ clinicName }} يوم {{ date }} الساعة {{ time }}. مستشفى جيدة',
    maxLength: 1000,
  })
  @IsString()
  @Length(1, 1000)
  bodyAr!: string;

  @ApiPropertyOptional({
    example:
      'Reminder: your appointment at {{ clinicName }} on {{ date }} at {{ time }}. Jayda Hospital',
    maxLength: 1000,
  })
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  bodyEn?: string;

  @ApiProperty({
    example: ['clinicName', 'date', 'time'],
    description: 'Exactly the {{ placeholders }} used in the bodies',
  })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @Matches(PARAM_NAME_REGEX, {
    each: true,
    message: 'each param must be letters, digits or _',
  })
  params!: string[];
}

export class UpdateNotificationTemplateDto {
  @ApiPropertyOptional({
    example:
      'تذكير: موعدك في {{ clinicName }} يوم {{ date }} الساعة {{ time }}',
  })
  @ValidateIf((o: UpdateNotificationTemplateDto) => o.bodyAr !== undefined)
  @IsString()
  @Length(1, 1000)
  bodyAr?: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Send null to remove the English body',
  })
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  bodyEn?: string | null;

  @ApiPropertyOptional({ example: ['clinicName', 'date', 'time'] })
  @ValidateIf((o: UpdateNotificationTemplateDto) => o.params !== undefined)
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @Matches(PARAM_NAME_REGEX, { each: true })
  params?: string[];

  @ApiPropertyOptional()
  @ValidateIf((o: UpdateNotificationTemplateDto) => o.active !== undefined)
  @IsBoolean()
  active?: boolean;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}

export class NotificationTemplateQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: NotificationChannel })
  @IsOptional()
  @IsEnum(NotificationChannel)
  channel?: NotificationChannel;

  @ApiPropertyOptional({ type: Boolean })
  @ToBoolean()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class NotificationTemplateResponseDto {
  @ApiProperty() code!: string;
  @ApiProperty({ enum: NotificationChannel }) channel!: NotificationChannel;
  @ApiProperty() bodyAr!: string;
  @ApiProperty({ nullable: true, type: String }) bodyEn!: string | null;
  @ApiProperty({ type: [String] }) params!: string[];
  @ApiProperty() active!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class NotificationTemplatePageDto {
  @ApiProperty({ type: [NotificationTemplateResponseDto] })
  items!: NotificationTemplateResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- channel config ----------------

export class UpsertChannelConfigDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({
    example: 'LOG',
    description:
      'IN_APP: INTERNAL. SMS / WHATSAPP: LOG (development simulator). Real providers come later',
  })
  @Matches(/^[A-Z][A-Z0-9_]{1,29}$/, {
    message: 'provider must be UPPER_SNAKE',
  })
  provider!: string;

  @ApiPropertyOptional({
    example: { senderName: 'JAYDA' },
    description:
      'Non-secret settings only. API keys come from environment variables',
  })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;

  @ApiPropertyOptional({
    example: 1,
    description: 'Required when the channel already has a configuration',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class ChannelConfigResponseDto {
  @ApiProperty({ enum: NotificationChannel }) channel!: NotificationChannel;
  @ApiProperty() enabled!: boolean;
  @ApiProperty() provider!: string;
  @ApiProperty({ type: Object }) settings!: Record<string, unknown>;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

// ---------------- opt-in ----------------

export class UpsertOptInDto {
  @ApiProperty({
    format: 'uuid',
    example: 'a98178fc-ad5b-4730-a795-a2c3b4e039a7',
    description: 'access.patient id',
  })
  @IsUUID()
  patientId!: string;

  @ApiProperty({
    enum: [NotificationChannel.SMS, NotificationChannel.WHATSAPP],
    example: NotificationChannel.SMS,
  })
  @IsEnum(NotificationChannel)
  channel!: NotificationChannel;

  @ApiProperty({ example: true })
  @IsBoolean()
  optedIn!: boolean;

  @ApiPropertyOptional({
    example: 'RECEPTION_FORM',
    description: 'Where the consent was collected',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  source?: string;
}

export class OptInQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ enum: NotificationChannel })
  @IsOptional()
  @IsEnum(NotificationChannel)
  channel?: NotificationChannel;
}

export class OptInResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) patientId!: string;
  @ApiProperty({ enum: NotificationChannel }) channel!: NotificationChannel;
  @ApiProperty() optedIn!: boolean;
  @ApiProperty({ nullable: true, type: String }) source!: string | null;
  @ApiProperty({ format: 'uuid' }) recordedBy!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty() version!: number;
}

export class OptInPageDto {
  @ApiProperty({ type: [OptInResponseDto] }) items!: OptInResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

// ---------------- notifications ----------------

export class SendNotificationDto {
  @ApiProperty({
    example: 'APPOINTMENT_REMINDER',
    description: 'The template decides the channel',
  })
  @Matches(NOTIFICATION_CODE_REGEX)
  templateCode!: string;

  @ApiProperty({ enum: RecipientType, example: RecipientType.PATIENT })
  @IsEnum(RecipientType)
  recipientType!: RecipientType;

  @ApiProperty({
    format: 'uuid',
    example: 'a98178fc-ad5b-4730-a795-a2c3b4e039a7',
  })
  @IsUUID()
  recipientId!: string;

  @ApiPropertyOptional({
    example: '+201000000004',
    description: 'Phone number. Required for SMS and WHATSAPP',
  })
  @Trim()
  @IsOptional()
  @Matches(PHONE_REGEX, {
    message:
      'recipientAddress must be 7 to 15 digits with an optional leading +',
  })
  recipientAddress?: string;

  @ApiPropertyOptional({ enum: DocumentLocale, default: DocumentLocale.AR })
  @IsOptional()
  @IsEnum(DocumentLocale)
  locale?: DocumentLocale;

  @ApiProperty({
    example: { clinicName: 'عيادة النساء', date: '2026-12-10', time: '10:30' },
    description:
      'Exactly the template params; text or numbers, max 100 characters each',
  })
  @IsObject()
  params!: Record<string, unknown>;

  @ApiPropertyOptional({
    example: '2026-12-09T08:00:00.000Z',
    description:
      'Send at or after this time (default now, at most 90 days ahead)',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  scheduledFor?: string;

  @ApiProperty({
    example: 'outpatient',
    description: 'Which service asked for the message',
  })
  @Matches(/^[a-z][a-z0-9-]{1,39}$/, {
    message: 'requestedByService must be lower kebab-case',
  })
  requestedByService!: string;
}

export class NotificationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: NotificationStatus })
  @IsOptional()
  @IsEnum(NotificationStatus)
  status?: NotificationStatus;

  @ApiPropertyOptional({ enum: NotificationChannel })
  @IsOptional()
  @IsEnum(NotificationChannel)
  channel?: NotificationChannel;

  @ApiPropertyOptional({ enum: RecipientType })
  @IsOptional()
  @IsEnum(RecipientType)
  recipientType?: RecipientType;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  recipientId?: string;

  @ApiPropertyOptional({ example: 'APPOINTMENT_REMINDER' })
  @IsOptional()
  @Matches(NOTIFICATION_CODE_REGEX)
  templateCode?: string;
}

export class DispatchDto {
  @ApiPropertyOptional({
    example: 50,
    default: 50,
    minimum: 1,
    maximum: 500,
    description: 'Most notifications to process in this run',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class DeliveryAttemptDto {
  @ApiProperty() attemptNo!: number;
  @ApiProperty() provider!: string;
  @ApiProperty({ enum: DeliveryOutcome }) outcome!: DeliveryOutcome;
  @ApiProperty({ nullable: true, type: String }) error!: string | null;
  @ApiProperty({ nullable: true, type: String }) providerRef!: string | null;
  @ApiProperty() at!: string;
}

export class NotificationResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: NotificationChannel }) channel!: NotificationChannel;
  @ApiProperty({ enum: RecipientType }) recipientType!: RecipientType;
  @ApiProperty({ format: 'uuid' }) recipientId!: string;
  @ApiProperty({ nullable: true, type: String }) recipientAddress!:
    string | null;
  @ApiProperty() templateCode!: string;
  @ApiProperty({ enum: DocumentLocale }) locale!: DocumentLocale;
  @ApiProperty({ type: Object }) params!: Record<string, string>;
  @ApiProperty({ description: 'The final text' }) message!: string;
  @ApiProperty() scheduledFor!: string;
  @ApiProperty({ enum: NotificationStatus }) status!: NotificationStatus;
  @ApiProperty() attempts!: number;
  @ApiProperty({ nullable: true, type: String }) sentAt!: string | null;
  @ApiProperty({ nullable: true, type: String }) lastError!: string | null;
  @ApiProperty() requestedByService!: string;
  @ApiProperty({ format: 'uuid' }) requestedBy!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ type: [DeliveryAttemptDto] })
  deliveryAttempts!: DeliveryAttemptDto[];
}

export class NotificationPageDto {
  @ApiProperty({ type: [NotificationResponseDto] })
  items!: NotificationResponseDto[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
}

export class DispatchResultDto {
  @ApiProperty() processed!: number;
  @ApiProperty() sent!: number;
  @ApiProperty({
    description: 'Failed for good (no retries left, or no consent)',
  })
  failed!: number;
  @ApiProperty({ description: 'Failed this time, will be retried later' })
  retrying!: number;
}
