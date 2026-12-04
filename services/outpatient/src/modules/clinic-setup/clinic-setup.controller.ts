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
import { ClinicSetupService } from './clinic-setup.service';
import {
  AppointmentTypePageDto,
  AppointmentTypeQueryDto,
  AppointmentTypeResponseDto,
  ClinicPageDto,
  ClinicQueryDto,
  ClinicResponseDto,
  CreateAppointmentTypeDto,
  CreateClinicDto,
  CreateSpecialtyDto,
  SpecialtyPageDto,
  SpecialtyQueryDto,
  SpecialtyResponseDto,
  UpdateAppointmentTypeDto,
  UpdateClinicDto,
  UpdateSpecialtyDto,
  VersionDto,
} from './dto/setup.dto';

@ApiTags('Specialties')
@ApiBearerAuth()
@Controller('specialties')
export class SpecialtiesController {
  constructor(private readonly service: ClinicSetupService) {}

  @Post()
  @RequirePermission(PERM.specialtyWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a specialty',
    description: `Permission: ${PERM.specialtyWrite}. Code is unique (409 DUPLICATE).`,
  })
  @ApiCreatedResponse({ type: SpecialtyResponseDto })
  @ApiStandardErrors(400, 401, 403, 409)
  create(
    @Body() dto: CreateSpecialtyDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<SpecialtyResponseDto> {
    return this.service.createSpecialty(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.specialtyRead)
  @ApiOperation({
    summary: 'List specialties',
    description: `Permission: ${PERM.specialtyRead}. Filters q, active. Sort: code, nameAr, createdAt.`,
  })
  @ApiOkResponse({ type: SpecialtyPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: SpecialtyQueryDto) {
    return this.service.listSpecialties(q);
  }

  @Get(':id')
  @RequirePermission(PERM.specialtyRead)
  @ApiOperation({
    summary: 'Get a specialty',
    description: `Permission: ${PERM.specialtyRead}.`,
  })
  @ApiOkResponse({ type: SpecialtyResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<SpecialtyResponseDto> {
    return this.service.getSpecialty(id);
  }

  @Patch(':id')
  @RequirePermission(PERM.specialtyWrite)
  @ApiOperation({
    summary: 'Rename a specialty',
    description: `Permission: ${PERM.specialtyWrite}. The code cannot change.`,
  })
  @ApiOkResponse({ type: SpecialtyResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateSpecialtyDto,
    @CurrentActor() actor: Actor,
  ): Promise<SpecialtyResponseDto> {
    return this.service.updateSpecialty(id, dto, actor);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.specialtyWrite)
  @ApiOperation({
    summary: 'Deactivate a specialty',
    description: `Permission: ${PERM.specialtyWrite}. Never deleted. Refused while it has active clinics (422 HAS_ACTIVE_CLINICS).`,
  })
  @ApiOkResponse({ type: SpecialtyResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<SpecialtyResponseDto> {
    return this.service.setSpecialtyActive(id, dto.version, false, actor);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequirePermission(PERM.specialtyWrite)
  @ApiOperation({
    summary: 'Reactivate a specialty',
    description: `Permission: ${PERM.specialtyWrite}.`,
  })
  @ApiOkResponse({ type: SpecialtyResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<SpecialtyResponseDto> {
    return this.service.setSpecialtyActive(id, dto.version, true, actor);
  }
}

@ApiTags('Clinics')
@ApiBearerAuth()
@Controller('clinics')
export class ClinicsController {
  constructor(private readonly service: ClinicSetupService) {}

  @Post()
  @RequirePermission(PERM.clinicWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a clinic',
    description: `Permission: ${PERM.clinicWrite}. The specialty must be active (422 SPECIALTY_INACTIVE). Two active clinics cannot share an Arabic name (409). Writes ClinicChanged.`,
  })
  @ApiCreatedResponse({ type: ClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  create(
    @Body() dto: CreateClinicDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<ClinicResponseDto> {
    return this.service.createClinic(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.clinicRead)
  @ApiOperation({
    summary: 'List clinics',
    description: `Permission: ${PERM.clinicRead}. Filters q, specialtyId, active. Sort: nameAr, createdAt.`,
  })
  @ApiOkResponse({ type: ClinicPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: ClinicQueryDto) {
    return this.service.listClinics(q);
  }

  @Get(':id')
  @RequirePermission(PERM.clinicRead)
  @ApiOperation({
    summary: 'Get a clinic',
    description: `Permission: ${PERM.clinicRead}.`,
  })
  @ApiOkResponse({ type: ClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<ClinicResponseDto> {
    return this.service.getClinic(id);
  }

  @Patch(':id')
  @RequirePermission(PERM.clinicWrite)
  @ApiOperation({
    summary: 'Update a clinic',
    description: `Permission: ${PERM.clinicWrite}. Send the fields to change plus version. Writes ClinicChanged.`,
  })
  @ApiOkResponse({ type: ClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateClinicDto,
    @CurrentActor() actor: Actor,
  ): Promise<ClinicResponseDto> {
    return this.service.updateClinic(id, dto, actor);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.clinicWrite)
  @ApiOperation({
    summary: 'Deactivate a clinic',
    description: `Permission: ${PERM.clinicWrite}. Refused while future booked appointments exist (422 HAS_FUTURE_APPOINTMENTS, with the list to move or cancel). Then its future free slots are closed. Writes ClinicChanged.`,
  })
  @ApiOkResponse({ type: ClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<ClinicResponseDto> {
    return this.service.setClinicActive(id, dto.version, false, actor);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequirePermission(PERM.clinicWrite)
  @ApiOperation({
    summary: 'Reactivate a clinic',
    description: `Permission: ${PERM.clinicWrite}. The specialty must be active. Slots the schedule closed are reopened.`,
  })
  @ApiOkResponse({ type: ClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<ClinicResponseDto> {
    return this.service.setClinicActive(id, dto.version, true, actor);
  }
}

@ApiTags('Appointment types')
@ApiBearerAuth()
@Controller('appointment-types')
export class AppointmentTypesController {
  constructor(private readonly service: ClinicSetupService) {}

  @Post()
  @RequirePermission(PERM.appointmentTypeWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create an appointment type',
    description: `Permission: ${PERM.appointmentTypeWrite}. For example new visit, follow-up, scan, procedure. Code is unique.`,
  })
  @ApiCreatedResponse({ type: AppointmentTypeResponseDto })
  @ApiStandardErrors(400, 401, 403, 409)
  create(
    @Body() dto: CreateAppointmentTypeDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<AppointmentTypeResponseDto> {
    return this.service.createType(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.appointmentTypeRead)
  @ApiOperation({
    summary: 'List appointment types',
    description: `Permission: ${PERM.appointmentTypeRead}. Filters q, active.`,
  })
  @ApiOkResponse({ type: AppointmentTypePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: AppointmentTypeQueryDto) {
    return this.service.listTypes(q);
  }

  @Get(':id')
  @RequirePermission(PERM.appointmentTypeRead)
  @ApiOperation({
    summary: 'Get an appointment type',
    description: `Permission: ${PERM.appointmentTypeRead}.`,
  })
  @ApiOkResponse({ type: AppointmentTypeResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(
    @Param('id', UuidParam()) id: string,
  ): Promise<AppointmentTypeResponseDto> {
    return this.service.getType(id);
  }

  @Patch(':id')
  @RequirePermission(PERM.appointmentTypeWrite)
  @ApiOperation({
    summary: 'Update an appointment type',
    description: `Permission: ${PERM.appointmentTypeWrite}.`,
  })
  @ApiOkResponse({ type: AppointmentTypeResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateAppointmentTypeDto,
    @CurrentActor() actor: Actor,
  ): Promise<AppointmentTypeResponseDto> {
    return this.service.updateType(id, dto, actor);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentTypeWrite)
  @ApiOperation({
    summary: 'Retire an appointment type',
    description: `Permission: ${PERM.appointmentTypeWrite}. Existing appointments keep it; it can no longer be booked.`,
  })
  @ApiOkResponse({ type: AppointmentTypeResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<AppointmentTypeResponseDto> {
    return this.service.setTypeActive(id, dto.version, false, actor);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequirePermission(PERM.appointmentTypeWrite)
  @ApiOperation({
    summary: 'Reactivate an appointment type',
    description: `Permission: ${PERM.appointmentTypeWrite}.`,
  })
  @ApiOkResponse({ type: AppointmentTypeResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<AppointmentTypeResponseDto> {
    return this.service.setTypeActive(id, dto.version, true, actor);
  }
}
