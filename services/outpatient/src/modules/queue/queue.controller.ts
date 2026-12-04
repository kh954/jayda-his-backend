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
import {
  DayListDto,
  DayListQueryDto,
  DisplayQueryDto,
  LeaveQueueDto,
  PriorityDto,
  QueueDisplayDto,
  QueueEntryResponseDto,
  QueuePageDto,
  QueueQueryDto,
  QueueVersionDto,
  WalkInDto,
} from './dto/queue.dto';
import { QueueService } from './queue.service';

@ApiTags('Queue')
@ApiBearerAuth()
@Controller()
export class QueueController {
  constructor(private readonly service: QueueService) {}

  @Post('queue/walk-ins')
  @RequirePermission(PERM.appointmentCheckIn)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Add a walk-in patient to today’s queue',
    description: `Permission: ${PERM.appointmentCheckIn}. Same queue as booked patients. 409 ALREADY_IN_QUEUE if the patient is already waiting today; 422 DOCTOR_NOT_IN_CLINIC / INVALID_STATE. Writes PatientCheckedIn (walkIn=true).`,
  })
  @ApiCreatedResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  walkIn(
    @Body() dto: WalkInDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<QueueEntryResponseDto> {
    return this.service.walkIn(dto, actor, key);
  }

  @Get('queue')
  @RequirePermission(PERM.queueRead)
  @ApiOperation({
    summary: 'The queue of a day',
    description: `Permission: ${PERM.queueRead}. Filters clinicId, doctorProfileId, date (default today), state. Waiting order: URGENT, PRIORITY, NORMAL, then queue number.`,
  })
  @ApiOkResponse({ type: QueuePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: QueueQueryDto) {
    return this.service.list(q);
  }

  @Get('queue/display')
  @RequirePermission(PERM.queueRead)
  @ApiOperation({
    summary: 'Waiting-room screen',
    description: `Permission: ${PERM.queueRead}. Who is being called and the next numbers. Numbers only, no patient names.`,
  })
  @ApiOkResponse({ type: QueueDisplayDto })
  @ApiStandardErrors(400, 401, 403, 404)
  display(@Query() q: DisplayQueryDto): Promise<QueueDisplayDto> {
    return this.service.display(q.clinicId);
  }

  @Get('queue/:id')
  @RequirePermission(PERM.queueRead)
  @ApiOperation({
    summary: 'Get a queue entry',
    description: `Permission: ${PERM.queueRead}.`,
  })
  @ApiOkResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<QueueEntryResponseDto> {
    return this.service.get(id);
  }

  @Get('day-list')
  @RequirePermission(PERM.queueRead)
  @ApiOperation({
    summary: "The day's list (per clinic) or the doctor's daily list",
    description: `Permission: ${PERM.queueRead}. clinicId or doctorProfileId, date (default today). Appointments and walk-ins in time order with their queue state and the counts per status.`,
  })
  @ApiOkResponse({ type: DayListDto })
  @ApiStandardErrors(400, 401, 403)
  dayList(@Query() q: DayListQueryDto): Promise<DayListDto> {
    return this.service.dayList(q);
  }

  @Post('queue/:id/call')
  @HttpCode(200)
  @RequirePermission(PERM.queueWrite)
  @ApiOperation({
    summary: 'Call the patient',
    description: `Permission: ${PERM.queueWrite}. WAITING or CALLED → CALLED. Only today's queue (422 NOT_TODAY).`,
  })
  @ApiOkResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  call(
    @Param('id', UuidParam()) id: string,
    @Body() dto: QueueVersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.service.call(id, dto.version, actor);
  }

  @Post('queue/:id/requeue')
  @HttpCode(200)
  @RequirePermission(PERM.queueWrite)
  @ApiOperation({
    summary: 'Put a called patient back to waiting',
    description: `Permission: ${PERM.queueWrite}. CALLED → WAITING (keeps the number).`,
  })
  @ApiOkResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  requeue(
    @Param('id', UuidParam()) id: string,
    @Body() dto: QueueVersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.service.requeue(id, dto.version, actor);
  }

  @Post('queue/:id/start')
  @HttpCode(200)
  @RequirePermission(PERM.queueWrite)
  @ApiOperation({
    summary: 'Start the consultation',
    description: `Permission: ${PERM.queueWrite}. WAITING or CALLED → IN_CONSULTATION; the appointment follows. One patient at a time per doctor (409 DOCTOR_BUSY). The consultation itself is opened in the clinical service.`,
  })
  @ApiOkResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  start(
    @Param('id', UuidParam()) id: string,
    @Body() dto: QueueVersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.service.start(id, dto.version, actor);
  }

  @Post('queue/:id/complete')
  @HttpCode(200)
  @RequirePermission(PERM.queueWrite)
  @ApiOperation({
    summary: 'Mark the consultation completed',
    description: `Permission: ${PERM.queueWrite}. IN_CONSULTATION → DONE; the appointment becomes COMPLETED.`,
  })
  @ApiOkResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  complete(
    @Param('id', UuidParam()) id: string,
    @Body() dto: QueueVersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.service.complete(id, dto.version, actor);
  }

  @Post('queue/:id/leave')
  @HttpCode(200)
  @RequirePermission(PERM.queueWrite)
  @ApiOperation({
    summary: 'The patient left before being seen',
    description: `Permission: ${PERM.queueWrite}. WAITING or CALLED → LEFT. The appointment behind it is cancelled with the reason (AppointmentCancelled).`,
  })
  @ApiOkResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  leave(
    @Param('id', UuidParam()) id: string,
    @Body() dto: LeaveQueueDto,
    @CurrentActor() actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.service.leave(id, dto, actor);
  }

  @Patch('queue/:id/priority')
  @RequirePermission(PERM.queueWrite)
  @ApiOperation({
    summary: 'Change the priority of a waiting patient',
    description: `Permission: ${PERM.queueWrite}. NORMAL, PRIORITY or URGENT.`,
  })
  @ApiOkResponse({ type: QueueEntryResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  priority(
    @Param('id', UuidParam()) id: string,
    @Body() dto: PriorityDto,
    @CurrentActor() actor: Actor,
  ): Promise<QueueEntryResponseDto> {
    return this.service.setPriority(id, dto, actor);
  }
}
