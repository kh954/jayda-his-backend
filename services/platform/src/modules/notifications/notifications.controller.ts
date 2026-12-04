import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiIdempotencyKey,
  UuidParam,
} from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { NotificationChannel } from '../../generated/prisma/client';
import {
  ChannelConfigResponseDto,
  CreateNotificationTemplateDto,
  DispatchDto,
  DispatchResultDto,
  NotificationPageDto,
  NotificationQueryDto,
  NotificationResponseDto,
  NotificationTemplatePageDto,
  NotificationTemplateQueryDto,
  NotificationTemplateResponseDto,
  OptInPageDto,
  OptInQueryDto,
  OptInResponseDto,
  SendNotificationDto,
  UpdateNotificationTemplateDto,
  UpsertChannelConfigDto,
  UpsertOptInDto,
} from './dto/notifications.dto';
import { NotificationConfigService } from './notification-config.service';
import { NotificationsService } from './notifications.service';

const channelPipe = new ParseEnumPipe(NotificationChannel);

@ApiTags('Notification templates')
@ApiBearerAuth()
@Controller('notification-templates')
export class NotificationTemplatesController {
  constructor(private readonly service: NotificationConfigService) {}

  @Post()
  @RequirePermission(PERM.notificationTemplateWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a notification template',
    description: `Permission: ${PERM.notificationTemplateWrite}. params must list exactly the {{ placeholders }} (422 TEMPLATE_PARAMS_MISMATCH). SMS / WhatsApp templates may not carry clinical or identifying params such as diagnosis, result, nationalId, fullName, mrn (422 SENSITIVE_PARAM).`,
  })
  @ApiCreatedResponse({ type: NotificationTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  create(
    @Body() dto: CreateNotificationTemplateDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<NotificationTemplateResponseDto> {
    return this.service.createTemplate(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.notificationTemplateRead)
  @ApiOperation({
    summary: 'List notification templates',
    description: `Permission: ${PERM.notificationTemplateRead}. Filters channel, active.`,
  })
  @ApiOkResponse({ type: NotificationTemplatePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: NotificationTemplateQueryDto) {
    return this.service.listTemplates(q);
  }

  @Get(':code')
  @RequirePermission(PERM.notificationTemplateRead)
  @ApiOperation({
    summary: 'Get a notification template',
    description: `Permission: ${PERM.notificationTemplateRead}.`,
  })
  @ApiOkResponse({ type: NotificationTemplateResponseDto })
  @ApiStandardErrors(401, 403, 404)
  get(@Param('code') code: string): Promise<NotificationTemplateResponseDto> {
    return this.service.getTemplate(code);
  }

  @Patch(':code')
  @RequirePermission(PERM.notificationTemplateWrite)
  @ApiOperation({
    summary: 'Change a notification template',
    description: `Permission: ${PERM.notificationTemplateWrite}. The channel cannot change. Queued messages use the new text when they are sent.`,
  })
  @ApiOkResponse({ type: NotificationTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('code') code: string,
    @Body() dto: UpdateNotificationTemplateDto,
    @CurrentActor() actor: Actor,
  ): Promise<NotificationTemplateResponseDto> {
    return this.service.updateTemplate(code, dto, actor);
  }
}

@ApiTags('Notification channels')
@ApiBearerAuth()
@Controller('channel-configs')
export class ChannelConfigsController {
  constructor(private readonly service: NotificationConfigService) {}

  @Get()
  @RequirePermission(PERM.channelConfigRead)
  @ApiOperation({
    summary: 'List channel settings',
    description: `Permission: ${PERM.channelConfigRead}.`,
  })
  @ApiOkResponse({ type: [ChannelConfigResponseDto] })
  @ApiStandardErrors(401, 403)
  list(): Promise<ChannelConfigResponseDto[]> {
    return this.service.listChannels();
  }

  @Get(':channel')
  @RequirePermission(PERM.channelConfigRead)
  @ApiParam({ name: 'channel', enum: NotificationChannel })
  @ApiOperation({
    summary: 'Get one channel',
    description: `Permission: ${PERM.channelConfigRead}.`,
  })
  @ApiOkResponse({ type: ChannelConfigResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(
    @Param('channel', channelPipe) channel: NotificationChannel,
  ): Promise<ChannelConfigResponseDto> {
    return this.service.getChannel(channel);
  }

  @Put(':channel')
  @RequirePermission(PERM.channelConfigWrite)
  @ApiParam({ name: 'channel', enum: NotificationChannel })
  @ApiOperation({
    summary: 'Turn a channel on or off and choose its provider',
    description: `Permission: ${PERM.channelConfigWrite}. Providers now: IN_APP=INTERNAL, SMS/WHATSAPP=LOG (simulator). Secrets in settings are refused (422 SECRET_NOT_ALLOWED). version is required when the channel already exists.`,
  })
  @ApiOkResponse({ type: ChannelConfigResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  upsert(
    @Param('channel', channelPipe) channel: NotificationChannel,
    @Body() dto: UpsertChannelConfigDto,
    @CurrentActor() actor: Actor,
  ): Promise<ChannelConfigResponseDto> {
    return this.service.upsertChannel(channel, dto, actor);
  }
}

@ApiTags('Patient message consent')
@ApiBearerAuth()
@Controller('opt-ins')
export class OptInsController {
  constructor(private readonly service: NotificationConfigService) {}

  @Put()
  @RequirePermission(PERM.optInWrite)
  @ApiOperation({
    summary: 'Record a patient consent (or withdrawal) for SMS / WhatsApp',
    description: `Permission: ${PERM.optInWrite}. One row per patient and channel; repeating updates it.`,
  })
  @ApiOkResponse({ type: OptInResponseDto })
  @ApiStandardErrors(400, 401, 403, 422)
  upsert(
    @Body() dto: UpsertOptInDto,
    @CurrentActor() actor: Actor,
  ): Promise<OptInResponseDto> {
    return this.service.upsertOptIn(dto, actor);
  }

  @Get()
  @RequirePermission(PERM.optInRead)
  @ApiOperation({
    summary: 'List consents',
    description: `Permission: ${PERM.optInRead}. Filters patientId, channel.`,
  })
  @ApiOkResponse({ type: OptInPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: OptInQueryDto) {
    return this.service.listOptIns(q);
  }
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Post()
  @RequirePermission(PERM.notificationSend)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Queue a notification',
    description:
      `Permission: ${PERM.notificationSend}. The template decides the channel. IN_APP goes to USER or STAFF (checked here). SMS / WHATSAPP need recipientAddress, and a PATIENT must have opted in. ` +
      '422 reasons: TEMPLATE_NOT_FOUND, TEMPLATE_INACTIVE, LOCALE_NOT_AVAILABLE, INVALID_PARAMS, INVALID_RECIPIENT, UNKNOWN_RECIPIENT, ADDRESS_REQUIRED, NO_OPT_IN, SCHEDULE_TOO_FAR.',
  })
  @ApiCreatedResponse({ type: NotificationResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  send(
    @Body() dto: SendNotificationDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<NotificationResponseDto> {
    return this.service.send(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.notificationRead)
  @ApiOperation({
    summary: 'List notifications',
    description: `Permission: ${PERM.notificationRead}. Filters status, channel, recipientType, recipientId, templateCode. Sort: createdAt, scheduledFor, status.`,
  })
  @ApiOkResponse({ type: NotificationPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: NotificationQueryDto) {
    return this.service.list(q);
  }

  @Get('inbox')
  @ApiOperation({
    summary: 'My in-app messages',
    description:
      'Any logged-in user. Delivered IN_APP messages addressed to you as a user or as a staff member.',
  })
  @ApiOkResponse({ type: NotificationPageDto })
  @ApiStandardErrors(400, 401)
  inbox(@CurrentActor() actor: Actor, @Query() q: NotificationQueryDto) {
    return this.service.inbox(actor, q);
  }

  @Post('dispatch')
  @HttpCode(200)
  @RequirePermission(PERM.notificationDispatch)
  @ApiOperation({
    summary: 'Send due notifications now',
    description: `Permission: ${PERM.notificationDispatch}. Processes QUEUED messages whose time has come. Failures retry after 5, 10, ... minutes up to NOTIFICATION_MAX_ATTEMPTS (default 3). In this phase call it from Postman or a scheduler.`,
  })
  @ApiOkResponse({ type: DispatchResultDto })
  @ApiStandardErrors(400, 401, 403)
  dispatch(
    @Body() dto: DispatchDto,
    @CurrentActor() actor: Actor,
  ): Promise<DispatchResultDto> {
    return this.service.dispatch(dto.limit ?? 50, actor);
  }

  @Get(':id')
  @RequirePermission(PERM.notificationRead)
  @ApiOperation({
    summary: 'Get a notification with its delivery attempts',
    description: `Permission: ${PERM.notificationRead}.`,
  })
  @ApiOkResponse({ type: NotificationResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<NotificationResponseDto> {
    return this.service.get(id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(PERM.notificationDispatch)
  @ApiOperation({
    summary: 'Cancel a queued notification',
    description: `Permission: ${PERM.notificationDispatch}. Only QUEUED (422 INVALID_STATE).`,
  })
  @ApiOkResponse({ type: NotificationResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 422)
  cancel(
    @Param('id', UuidParam()) id: string,
    @CurrentActor() actor: Actor,
  ): Promise<NotificationResponseDto> {
    return this.service.cancel(id, actor);
  }
}
