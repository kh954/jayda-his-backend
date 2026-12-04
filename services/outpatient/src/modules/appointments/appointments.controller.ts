import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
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
import { AppointmentsService } from './appointments.service';
import {
  AppointmentPageDto,
  AppointmentQueryDto,
  AppointmentResponseDto,
  BookAppointmentDto,
  CancelAppointmentDto,
  CancelResultDto,
  CheckInDto,
  MarkNoShowsDto,
  MarkNoShowsResultDto,
  RescheduleDto,
  SlipDto,
} from './dto/appointments.dto';

@ApiTags('Appointments')
@ApiBearerAuth()
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly service: AppointmentsService) {}

  @Post()
  @RequirePermission(PERM.appointmentWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Book an appointment in a slot',
    description:
      `Permission: ${PERM.appointmentWrite}. The slot is locked while booking, so two clerks can never book the same place. ` +
      `409 reasons: SLOT_FULL, SLOT_HELD (another user holds it), PATIENT_TIME_CONFLICT. 422 reasons: SLOT_IN_PAST, SLOT_UNAVAILABLE, TYPE_INACTIVE, OVERBOOK_LIMIT_REACHED. ` +
      `overbook=true needs ${PERM.appointmentOverbook} (403 otherwise). Writes AppointmentBooked.`,
  })
  @ApiCreatedResponse({ type: AppointmentResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  book(
    @Body() dto: BookAppointmentDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<AppointmentResponseDto> {
    return this.service.book(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.appointmentRead)
  @ApiOperation({
    summary: 'List appointments',
    description: `Permission: ${PERM.appointmentRead}. Filters clinicId, doctorProfileId, patientId, status, source, ivfCycleId, from, to (local dates, at most 93 days). Sort: startsAt, bookedAt, status.`,
  })
  @ApiOkResponse({ type: AppointmentPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: AppointmentQueryDto) {
    return this.service.list(q);
  }

  @Post('mark-no-shows')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentCheckIn)
  @ApiOperation({
    summary: 'Mark the day’s missed appointments as no-show',
    description: `Permission: ${PERM.appointmentCheckIn}. Every BOOKED appointment of the date whose start + NO_SHOW_GRACE_MINUTES (30) has passed. Safe to repeat. Writes AppointmentNoShow for each.`,
  })
  @ApiOkResponse({ type: MarkNoShowsResultDto })
  @ApiStandardErrors(400, 401, 403, 422)
  markNoShows(
    @Body() dto: MarkNoShowsDto,
    @CurrentActor() actor: Actor,
  ): Promise<MarkNoShowsResultDto> {
    return this.service.markNoShows(dto, actor);
  }

  @Get(':id')
  @RequirePermission(PERM.appointmentRead)
  @ApiOperation({
    summary: 'Get an appointment with its history',
    description: `Permission: ${PERM.appointmentRead}.`,
  })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<AppointmentResponseDto> {
    return this.service.get(id);
  }

  @Get(':id/slip')
  @RequirePermission(PERM.appointmentRead)
  @ApiOperation({
    summary: 'Values for the printed appointment slip',
    description: `Permission: ${PERM.appointmentRead}. Send this body to platform-service POST /api/v1/platform/documents to render and print the slip.`,
  })
  @ApiOkResponse({ type: SlipDto })
  @ApiStandardErrors(400, 401, 403, 404, 422)
  slip(@Param('id', UuidParam()) id: string): Promise<SlipDto> {
    return this.service.slip(id);
  }

  @Post(':id/reschedule')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentWrite)
  @ApiOperation({
    summary: 'Move a booked appointment to another slot',
    description: `Permission: ${PERM.appointmentWrite}. The old appointment is cancelled with the reason, a new one is booked (rescheduledFrom links them). Same rules as booking. Writes AppointmentRescheduled.`,
  })
  @ApiOkResponse({
    type: AppointmentResponseDto,
    description: 'The NEW appointment',
  })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reschedule(
    @Param('id', UuidParam()) id: string,
    @Body() dto: RescheduleDto,
    @CurrentActor() actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.service.reschedule(id, dto, actor);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentWrite)
  @ApiOperation({
    summary: 'Cancel a booked appointment',
    description: `Permission: ${PERM.appointmentWrite}. Reason required. Only BOOKED (an arrived patient leaving uses the queue). Returns waitlisted patients who wanted that day. Writes AppointmentCancelled.`,
  })
  @ApiOkResponse({ type: CancelResultDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  cancel(
    @Param('id', UuidParam()) id: string,
    @Body() dto: CancelAppointmentDto,
    @CurrentActor() actor: Actor,
  ): Promise<CancelResultDto> {
    return this.service.cancel(id, dto, actor);
  }

  @Post(':id/check-in')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentCheckIn)
  @ApiOperation({
    summary: 'Patient arrived: check in and give a queue number',
    description: `Permission: ${PERM.appointmentCheckIn}. Only on the appointment day (422 NOT_TODAY). Status becomes ARRIVED and the patient joins the doctor's queue. Writes PatientCheckedIn (opens the visit in access and the fee in billing, later).`,
  })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  checkIn(
    @Param('id', UuidParam()) id: string,
    @Body() dto: CheckInDto,
    @CurrentActor() actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.service.checkIn(id, dto, actor);
  }

  @Post(':id/no-show')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentCheckIn)
  @ApiOperation({
    summary: 'Record a no-show',
    description: `Permission: ${PERM.appointmentCheckIn}. Only BOOKED, and only NO_SHOW_GRACE_MINUTES after the start (422 TOO_EARLY). Writes AppointmentNoShow.`,
  })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  noShow(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<AppointmentResponseDto> {
    return this.service.noShow(id, dto.version, actor);
  }
}
