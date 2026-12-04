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
import { VersionDto } from '../clinic-setup/dto/setup.dto';
import {
  BlockSlotDto,
  CreateScheduleExceptionDto,
  CreateScheduleTemplateDto,
  GenerateSlotsDto,
  HoldSlotDto,
  ScheduleExceptionPageDto,
  ScheduleExceptionQueryDto,
  ScheduleExceptionResponseDto,
  ScheduleTemplatePageDto,
  ScheduleTemplateQueryDto,
  ScheduleTemplateResponseDto,
  SlotChangesDto,
  SlotPageDto,
  SlotQueryDto,
  SlotResponseDto,
  UpdateScheduleTemplateDto,
} from './dto/schedules.dto';
import { SchedulesService } from './schedules.service';
import { SlotsService } from './slots.service';

@ApiTags('Schedules')
@ApiBearerAuth()
@Controller()
export class SchedulesController {
  constructor(private readonly service: SchedulesService) {}

  @Post('doctor-clinics/:id/schedule-templates')
  @RequirePermission(PERM.scheduleWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Add a weekly session for a doctor at a clinic',
    description:
      `Permission: ${PERM.scheduleWrite}. Times are hospital local time. The doctor cannot have two sessions at the same time in any clinic (409 SCHEDULE_OVERLAP). ` +
      'Slots are created at once up to SLOT_HORIZON_WEEKS ahead; the response says how many. 422 reasons: SESSION_TOO_SHORT, INVALID_STATE.',
  })
  @ApiCreatedResponse({ type: ScheduleTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  createTemplate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: CreateScheduleTemplateDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<ScheduleTemplateResponseDto> {
    return this.service.createTemplate(id, dto, actor, key);
  }

  @Get('schedule-templates')
  @RequirePermission(PERM.scheduleRead)
  @ApiOperation({
    summary: 'List weekly sessions',
    description: `Permission: ${PERM.scheduleRead}. Filters doctorProfileId, doctorClinicId, clinicId, activeOn. Sort: weekday, startTime, validFrom.`,
  })
  @ApiOkResponse({ type: ScheduleTemplatePageDto })
  @ApiStandardErrors(400, 401, 403)
  listTemplates(@Query() q: ScheduleTemplateQueryDto) {
    return this.service.listTemplates(q);
  }

  @Get('schedule-templates/:id')
  @RequirePermission(PERM.scheduleRead)
  @ApiOperation({
    summary: 'Get a weekly session',
    description: `Permission: ${PERM.scheduleRead}.`,
  })
  @ApiOkResponse({ type: ScheduleTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  getTemplate(
    @Param('id', UuidParam()) id: string,
  ): Promise<ScheduleTemplateResponseDto> {
    return this.service.getTemplate(id);
  }

  @Patch('schedule-templates/:id')
  @RequirePermission(PERM.scheduleWrite)
  @ApiOperation({
    summary: 'End a weekly session or change its overbook limit',
    description: `Permission: ${PERM.scheduleWrite}. Sessions are not edited in place: set validTo and add a new session. Free slots after validTo are closed; booked ones are listed in slots.conflicts.`,
  })
  @ApiOkResponse({ type: ScheduleTemplateResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  updateTemplate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateScheduleTemplateDto,
    @CurrentActor() actor: Actor,
  ): Promise<ScheduleTemplateResponseDto> {
    return this.service.updateTemplate(id, dto, actor);
  }

  @Post('schedule-exceptions')
  @RequirePermission(PERM.scheduleWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Record leave, a holiday, a closure or an extra session',
    description:
      `Permission: ${PERM.scheduleWrite}. LEAVE needs a doctor. HOLIDAY / CLOSURE without a doctor apply to everyone. EXTRA_SESSION needs doctorClinicId, startTime, endTime and must not overlap other sessions (409). ` +
      'Free slots in a closed range are blocked; booked appointments there are returned in slots.conflicts to move or cancel. 422 reasons: DATE_IN_PAST, SESSION_TOO_SHORT, INVALID_STATE.',
  })
  @ApiCreatedResponse({ type: ScheduleExceptionResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  createException(
    @Body() dto: CreateScheduleExceptionDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<ScheduleExceptionResponseDto> {
    return this.service.createException(dto, actor, key);
  }

  @Get('schedule-exceptions')
  @RequirePermission(PERM.scheduleRead)
  @ApiOperation({
    summary: 'List exceptions',
    description: `Permission: ${PERM.scheduleRead}. Filters doctorProfileId (includes hospital-wide), kind, from, to, active.`,
  })
  @ApiOkResponse({ type: ScheduleExceptionPageDto })
  @ApiStandardErrors(400, 401, 403)
  listExceptions(@Query() q: ScheduleExceptionQueryDto) {
    return this.service.listExceptions(q);
  }

  @Get('schedule-exceptions/:id')
  @RequirePermission(PERM.scheduleRead)
  @ApiOperation({
    summary: 'Get an exception',
    description: `Permission: ${PERM.scheduleRead}.`,
  })
  @ApiOkResponse({ type: ScheduleExceptionResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  getException(
    @Param('id', UuidParam()) id: string,
  ): Promise<ScheduleExceptionResponseDto> {
    return this.service.getException(id);
  }

  @Post('schedule-exceptions/:id/cancel')
  @HttpCode(200)
  @RequirePermission(PERM.scheduleWrite)
  @ApiOperation({
    summary: 'Cancel an exception',
    description: `Permission: ${PERM.scheduleWrite}. Slots closed by a leave are reopened; free slots of an extra session are closed.`,
  })
  @ApiOkResponse({ type: ScheduleExceptionResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  cancelException(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<ScheduleExceptionResponseDto> {
    return this.service.cancelException(id, dto.version, actor);
  }
}

@ApiTags('Slots')
@ApiBearerAuth()
@Controller('slots')
export class SlotsController {
  constructor(private readonly service: SlotsService) {}

  @Post('generate')
  @HttpCode(200)
  @RequirePermission(PERM.slotWrite)
  @ApiOperation({
    summary: 'Generate and re-sync slots from the schedule',
    description: `Permission: ${PERM.slotWrite}. Default range today .. today + SLOT_HORIZON_WEEKS (6). Safe to repeat: creates missing slots, closes free slots the schedule dropped, reopens slots a cancelled leave freed. Never touches past slots.`,
  })
  @ApiOkResponse({ type: SlotChangesDto })
  @ApiStandardErrors(400, 401, 403, 404, 422)
  generate(@Body() dto: GenerateSlotsDto, @CurrentActor() actor: Actor) {
    return this.service.generate(dto, actor);
  }

  @Get()
  @RequirePermission(PERM.slotRead)
  @ApiOperation({
    summary: 'Slot calendar (day or week)',
    description: `Permission: ${PERM.slotRead}. Filters clinicId, doctorProfileId, doctorClinicId, from, to (local dates, at most 31 days, default this week), status. available=true gives only slots that can be booked now.`,
  })
  @ApiOkResponse({ type: SlotPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: SlotQueryDto) {
    return this.service.list(q);
  }

  @Get(':id')
  @RequirePermission(PERM.slotRead)
  @ApiOperation({
    summary: 'Get a slot',
    description: `Permission: ${PERM.slotRead}.`,
  })
  @ApiOkResponse({ type: SlotResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<SlotResponseDto> {
    return this.service.get(id);
  }

  @Post(':id/hold')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentWrite)
  @ApiOperation({
    summary: 'Hold a slot while registering the patient',
    description: `Permission: ${PERM.appointmentWrite}. For SLOT_HOLD_MINUTES (10) by default; holding again extends it. Others get 409 SLOT_HELD until it is released, booked or expires. 422 SLOT_UNAVAILABLE when it cannot be booked.`,
  })
  @ApiOkResponse({ type: SlotResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  hold(
    @Param('id', UuidParam()) id: string,
    @Body() dto: HoldSlotDto,
    @CurrentActor() actor: Actor,
  ): Promise<SlotResponseDto> {
    return this.service.hold(id, dto, actor);
  }

  @Post(':id/release')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentWrite)
  @ApiOperation({
    summary: 'Release a held slot',
    description: `Permission: ${PERM.appointmentWrite}. Only the holder, or a user who also has ${PERM.slotWrite}.`,
  })
  @ApiOkResponse({ type: SlotResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 422)
  release(
    @Param('id', UuidParam()) id: string,
    @CurrentActor() actor: Actor,
  ): Promise<SlotResponseDto> {
    return this.service.release(id, actor);
  }

  @Post(':id/block')
  @HttpCode(200)
  @RequirePermission(PERM.slotWrite)
  @ApiOperation({
    summary: 'Close one slot by hand',
    description: `Permission: ${PERM.slotWrite}. Only without appointments (422 SLOT_HAS_APPOINTMENTS). Stays closed when slots are generated again.`,
  })
  @ApiOkResponse({ type: SlotResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  block(
    @Param('id', UuidParam()) id: string,
    @Body() dto: BlockSlotDto,
    @CurrentActor() actor: Actor,
  ): Promise<SlotResponseDto> {
    return this.service.block(id, dto, actor);
  }

  @Post(':id/unblock')
  @HttpCode(200)
  @RequirePermission(PERM.slotWrite)
  @ApiOperation({
    summary: 'Reopen a slot closed by hand',
    description: `Permission: ${PERM.slotWrite}. Slots the schedule closed cannot be reopened here (422 SCHEDULE_BLOCKED): change the schedule.`,
  })
  @ApiOkResponse({ type: SlotResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  unblock(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<SlotResponseDto> {
    return this.service.unblock(id, dto.version, actor);
  }
}
