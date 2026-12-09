import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey, UuidParam } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { VersionDto } from '../../common/dto/version.dto';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import {
  AdmitStayDto, BedAssignmentResponseDto, ClinicalDischargeDto, CompanionDto, CompanionResponseDto, CreateStayDto,
  StayPageDto, StayQueryDto, StayResponseDto, TransferStayDto,
} from './dto/stays.dto';
import { StaysService } from './stays.service';

@ApiTags('Stays')
@ApiBearerAuth()
@Controller()
export class StaysController {
  constructor(private readonly service: StaysService) {}

  @Post('visits/:visitId/stays')
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({
    summary: 'Plan a stay (an admission) for a visit',
    description: `Permission: ${PERM.stayWrite}. The visit must be open and not OUTPATIENT, and have no other unfinished stay. Companions can be listed now or added later.`,
  })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 422, 500)
  create(@Param('visitId', UuidParam()) visitId: string, @Body() dto: CreateStayDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string) {
    return this.service.create(visitId, dto, actor, key);
  }

  @Get('stays')
  @RequirePermission(PERM.stayRead)
  @ApiOperation({ summary: 'Search stays', description: `Permission: ${PERM.stayRead}. Filter by status, visit or patient. Newest first.` })
  @ApiOkResponse({ type: StayPageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  search(@Query() query: StayQueryDto) {
    return this.service.search(query);
  }

  @Get('stays/:id')
  @RequirePermission(PERM.stayRead)
  @ApiOperation({ summary: 'Get one stay', description: `Permission: ${PERM.stayRead}. Shows the current bed and what still blocks a departure.` })
  @ApiOkResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  getOne(@Param('id', UuidParam()) id: string) {
    return this.service.getOne(id);
  }

  @Get('stays/:id/bed-assignments')
  @RequirePermission(PERM.stayRead)
  @ApiOperation({ summary: 'The beds a stay used, in order', description: `Permission: ${PERM.stayRead}. Billing uses these rows for room-night charges.` })
  @ApiOkResponse({ type: [BedAssignmentResponseDto] })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  assignments(@Param('id', UuidParam()) id: string) {
    return this.service.assignments(id);
  }

  @Post('stays/:id/companions')
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({ summary: 'Add a companion', description: `Permission: ${PERM.stayWrite}. Not allowed once the stay is departed or cancelled.` })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: CompanionResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 422, 500)
  addCompanion(@Param('id', UuidParam()) id: string, @Body() dto: CompanionDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string) {
    return this.service.addCompanion(id, dto, actor, key);
  }

  @Post('stays/:id/admit')
  @HttpCode(200)
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({
    summary: 'Admit the patient into a bed',
    description: `Permission: ${PERM.stayWrite}. PLANNED to ADMITTED. The bed must be VACANT; it becomes OCCUPIED and a bed assignment starts. Writes PatientAdmitted.`,
  })
  @ApiOkResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  admit(@Param('id', UuidParam()) id: string, @Body() dto: AdmitStayDto, @CurrentActor() actor: Actor) {
    return this.service.admit(id, dto, actor);
  }

  @Post('stays/:id/transfer')
  @HttpCode(200)
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({
    summary: 'Move the patient to another bed',
    description: `Permission: ${PERM.stayWrite}. The old bed goes to CLEANING, the new (VACANT) bed to OCCUPIED, and a new bed assignment starts. Writes PatientTransferred.`,
  })
  @ApiOkResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  transfer(@Param('id', UuidParam()) id: string, @Body() dto: TransferStayDto, @CurrentActor() actor: Actor) {
    return this.service.transfer(id, dto, actor);
  }

  @Post('stays/:id/clinical-discharge')
  @HttpCode(200)
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({
    summary: 'Record the clinical discharge',
    description: `Permission: ${PERM.stayWrite}. The doctor released the patient. The bed becomes AWAITING_EXIT. Later this is driven by the clinical service's ClinicalDischargeCompleted event.`,
  })
  @ApiOkResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  clinicalDischarge(@Param('id', UuidParam()) id: string, @Body() dto: ClinicalDischargeDto, @CurrentActor() actor: Actor) {
    return this.service.clinicalDischarge(id, dto, actor);
  }

  @Post('stays/:id/financial-clear')
  @HttpCode(200)
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({
    summary: 'Record the financial clearance',
    description: `Permission: ${PERM.stayWrite}. The account is settled. Allowed before or after the clinical discharge. Later this is driven by billing's AccountCleared event.`,
  })
  @ApiOkResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  financialClear(@Param('id', UuidParam()) id: string, @Body() dto: VersionDto, @CurrentActor() actor: Actor) {
    return this.service.financialClear(id, dto.version, actor);
  }

  @Post('stays/:id/depart')
  @HttpCode(200)
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({
    summary: 'The patient leaves',
    description: `Permission: ${PERM.stayWrite}. Needs both the clinical discharge and the financial clearance (422 DEPARTURE_BLOCKED lists what is missing). The bed goes to CLEANING. Writes PatientDeparted.`,
  })
  @ApiOkResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  depart(@Param('id', UuidParam()) id: string, @Body() dto: VersionDto, @CurrentActor() actor: Actor) {
    return this.service.depart(id, dto.version, actor);
  }

  @Post('stays/:id/cancel')
  @HttpCode(200)
  @RequirePermission(PERM.stayWrite)
  @ApiOperation({ summary: 'Cancel a planned stay', description: `Permission: ${PERM.stayWrite}. Only a PLANNED stay (never admitted) can be cancelled.` })
  @ApiOkResponse({ type: StayResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  cancel(@Param('id', UuidParam()) id: string, @Body() dto: VersionDto, @CurrentActor() actor: Actor) {
    return this.service.cancel(id, dto.version, actor);
  }
}
