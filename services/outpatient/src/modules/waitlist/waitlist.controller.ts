import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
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
import { AppointmentResponseDto } from '../appointments/dto/appointments.dto';
import { VersionDto } from '../clinic-setup/dto/setup.dto';
import { SlotResponseDto } from '../schedules/dto/schedules.dto';
import {
  BookFromWaitlistDto,
  CreateReminderRuleDto,
  CreateWaitlistDto,
  DueReminderDto,
  DueRemindersQueryDto,
  FollowUpDto,
  ReminderRulePageDto,
  ReminderRuleQueryDto,
  ReminderRuleResponseDto,
  UpdateReminderRuleDto,
  WaitlistPageDto,
  WaitlistQueryDto,
  WaitlistResponseDto,
} from './dto/waitlist.dto';
import { RemindersService } from './reminders.service';
import { WaitlistService } from './waitlist.service';

@ApiTags('Waitlist')
@ApiBearerAuth()
@Controller()
export class WaitlistController {
  constructor(private readonly service: WaitlistService) {}

  @Post('waitlist')
  @RequirePermission(PERM.waitlistWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Add a patient who wants an earlier slot',
    description: `Permission: ${PERM.waitlistWrite}. Wanted days from today, at most 91 days long. One open entry per patient, clinic and doctor (409 DUPLICATE). 422 reasons: DATE_IN_PAST, CLINIC_INACTIVE, DOCTOR_NOT_IN_CLINIC.`,
  })
  @ApiCreatedResponse({ type: WaitlistResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  create(
    @Body() dto: CreateWaitlistDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<WaitlistResponseDto> {
    return this.service.create(dto, actor, key);
  }

  @Get('waitlist')
  @RequirePermission(PERM.waitlistRead)
  @ApiOperation({
    summary: 'List the waitlist',
    description: `Permission: ${PERM.waitlistRead}. Filters clinicId, doctorProfileId, patientId, status. Sort: createdAt (first come first served), desiredFrom.`,
  })
  @ApiOkResponse({ type: WaitlistPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: WaitlistQueryDto) {
    return this.service.list(q);
  }

  @Get('waitlist/:id')
  @RequirePermission(PERM.waitlistRead)
  @ApiOperation({
    summary: 'Get a waitlist entry',
    description: `Permission: ${PERM.waitlistRead}.`,
  })
  @ApiOkResponse({ type: WaitlistResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<WaitlistResponseDto> {
    return this.service.get(id);
  }

  @Get('waitlist/:id/matching-slots')
  @RequirePermission(PERM.waitlistRead)
  @ApiOperation({
    summary: 'Free slots that fit the entry',
    description: `Permission: ${PERM.waitlistRead}. Same clinic (and doctor), inside the wanted days, soonest first, at most 50.`,
  })
  @ApiOkResponse({ type: [SlotResponseDto] })
  @ApiStandardErrors(400, 401, 403, 404)
  matching(@Param('id', UuidParam()) id: string): Promise<SlotResponseDto[]> {
    return this.service.matchingSlots(id);
  }

  @Post('waitlist/:id/book')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentWrite)
  @ApiOperation({
    summary: 'Book the waitlisted patient into a slot',
    description: `Permission: ${PERM.appointmentWrite}. The slot must fit the entry (422 SLOT_OUTSIDE_WAITLIST). Same rules as booking. The entry becomes BOOKED.`,
  })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  book(
    @Param('id', UuidParam()) id: string,
    @Body() dto: BookFromWaitlistDto,
    @CurrentActor() actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.service.book(id, dto, actor);
  }

  @Post('waitlist/:id/cancel')
  @HttpCode(200)
  @RequirePermission(PERM.waitlistWrite)
  @ApiOperation({
    summary: 'Remove a patient from the waitlist',
    description: `Permission: ${PERM.waitlistWrite}. Only WAITING entries.`,
  })
  @ApiOkResponse({ type: WaitlistResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  cancel(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<WaitlistResponseDto> {
    return this.service.cancel(id, dto.version, actor);
  }

  @Post('appointments/:id/follow-up')
  @RequirePermission(PERM.waitlistWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Doctor requests a follow-up appointment',
    description: `Permission: ${PERM.waitlistWrite}. During or after the consultation. Puts the patient on the waitlist of the same clinic and doctor, from today + afterDays for windowDays (default 7); reception books it.`,
  })
  @ApiCreatedResponse({ type: WaitlistResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  followUp(
    @Param('id', UuidParam()) id: string,
    @Body() dto: FollowUpDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<WaitlistResponseDto> {
    return this.service.followUp(id, dto, actor, key);
  }
}

@ApiTags('Reminders')
@ApiBearerAuth()
@Controller()
export class RemindersController {
  constructor(private readonly service: RemindersService) {}

  @Post('reminder-rules')
  @RequirePermission(PERM.reminderWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Add a reminder rule to a clinic',
    description: `Permission: ${PERM.reminderWrite}. For example SMS 24 hours before. Unique per clinic, hours and channel.`,
  })
  @ApiCreatedResponse({ type: ReminderRuleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409)
  create(
    @Body() dto: CreateReminderRuleDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<ReminderRuleResponseDto> {
    return this.service.create(dto, actor, key);
  }

  @Get('reminder-rules')
  @RequirePermission(PERM.reminderRead)
  @ApiOperation({
    summary: 'List reminder rules',
    description: `Permission: ${PERM.reminderRead}. Filter clinicId.`,
  })
  @ApiOkResponse({ type: ReminderRulePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: ReminderRuleQueryDto) {
    return this.service.list(q);
  }

  @Patch('reminder-rules/:id')
  @RequirePermission(PERM.reminderWrite)
  @ApiOperation({
    summary: 'Change or switch off a reminder rule',
    description: `Permission: ${PERM.reminderWrite}.`,
  })
  @ApiOkResponse({ type: ReminderRuleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateReminderRuleDto,
    @CurrentActor() actor: Actor,
  ): Promise<ReminderRuleResponseDto> {
    return this.service.update(id, dto, actor);
  }

  @Get('reminders/due')
  @RequirePermission(PERM.reminderRead)
  @ApiOperation({
    summary: 'Reminders due in a time window',
    description: `Permission: ${PERM.reminderRead}. Default the next hour; at most 7 days. Each item holds the body to send to platform-service POST /api/v1/platform/notifications. Outpatient never sends messages itself.`,
  })
  @ApiOkResponse({ type: [DueReminderDto] })
  @ApiStandardErrors(400, 401, 403)
  due(@Query() q: DueRemindersQueryDto): Promise<DueReminderDto[]> {
    return this.service.due(q);
  }
}
