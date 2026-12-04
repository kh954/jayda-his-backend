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
import { DoctorsService } from './doctors.service';
import {
  AssignClinicDto,
  CreateDoctorProfileDto,
  DoctorClinicResponseDto,
  DoctorProfilePageDto,
  DoctorProfileQueryDto,
  DoctorProfileResponseDto,
  UpdateDoctorClinicDto,
  UpdateDoctorProfileDto,
} from './dto/doctors.dto';

@ApiTags('Doctors')
@ApiBearerAuth()
@Controller()
export class DoctorsController {
  constructor(private readonly service: DoctorsService) {}

  @Post('doctor-profiles')
  @RequirePermission(PERM.doctorWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a doctor profile (step 2 of adding a doctor)',
    description: `Permission: ${PERM.doctorWrite}. Step 1 is the staff record in platform-service. One profile per staff member (409 DUPLICATE). Writes DoctorProfileChanged.`,
  })
  @ApiCreatedResponse({ type: DoctorProfileResponseDto })
  @ApiStandardErrors(400, 401, 403, 409)
  create(
    @Body() dto: CreateDoctorProfileDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<DoctorProfileResponseDto> {
    return this.service.create(dto, actor, key);
  }

  @Get('doctor-profiles')
  @RequirePermission(PERM.doctorRead)
  @ApiOperation({
    summary: 'List doctors',
    description: `Permission: ${PERM.doctorRead}. Filters q, clinicId (actively serving), staffId, active. Sort: displayNameAr, createdAt.`,
  })
  @ApiOkResponse({ type: DoctorProfilePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: DoctorProfileQueryDto) {
    return this.service.list(q);
  }

  @Get('doctor-profiles/:id')
  @RequirePermission(PERM.doctorRead)
  @ApiOperation({
    summary: 'Get a doctor with the clinics served',
    description: `Permission: ${PERM.doctorRead}.`,
  })
  @ApiOkResponse({ type: DoctorProfileResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<DoctorProfileResponseDto> {
    return this.service.get(id);
  }

  @Patch('doctor-profiles/:id')
  @RequirePermission(PERM.doctorWrite)
  @ApiOperation({
    summary: 'Update a doctor profile',
    description: `Permission: ${PERM.doctorWrite}. Writes DoctorProfileChanged.`,
  })
  @ApiOkResponse({ type: DoctorProfileResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateDoctorProfileDto,
    @CurrentActor() actor: Actor,
  ): Promise<DoctorProfileResponseDto> {
    return this.service.update(id, dto, actor);
  }

  @Post('doctor-profiles/:id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.doctorWrite)
  @ApiOperation({
    summary: 'Deactivate a doctor (removing a doctor)',
    description: `Permission: ${PERM.doctorWrite}. Never deletes. Refused while future booked appointments exist (422 HAS_FUTURE_APPOINTMENTS lists them to move or cancel). Then all the doctor's future free slots are closed.`,
  })
  @ApiOkResponse({ type: DoctorProfileResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<DoctorProfileResponseDto> {
    return this.service.setActive(id, dto.version, false, actor);
  }

  @Post('doctor-profiles/:id/reactivate')
  @HttpCode(200)
  @RequirePermission(PERM.doctorWrite)
  @ApiOperation({
    summary: 'Reactivate a doctor',
    description: `Permission: ${PERM.doctorWrite}. Slots the schedule closed are reopened.`,
  })
  @ApiOkResponse({ type: DoctorProfileResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<DoctorProfileResponseDto> {
    return this.service.setActive(id, dto.version, true, actor);
  }

  @Post('doctor-profiles/:id/clinics')
  @RequirePermission(PERM.doctorWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Assign the doctor to a clinic',
    description: `Permission: ${PERM.doctorWrite}. Sets consultation length and fee codes (prices stay in billing). Doctor and clinic must be active. Once per doctor and clinic (409; reactivate an old one).`,
  })
  @ApiCreatedResponse({ type: DoctorClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  assign(
    @Param('id', UuidParam()) id: string,
    @Body() dto: AssignClinicDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<DoctorClinicResponseDto> {
    return this.service.assignClinic(id, dto, actor, key);
  }

  @Patch('doctor-clinics/:id')
  @RequirePermission(PERM.doctorWrite)
  @ApiOperation({
    summary: 'Change consultation length or fee codes',
    description: `Permission: ${PERM.doctorWrite}.`,
  })
  @ApiOkResponse({ type: DoctorClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  updateClinic(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateDoctorClinicDto,
    @CurrentActor() actor: Actor,
  ): Promise<DoctorClinicResponseDto> {
    return this.service.updateDoctorClinic(id, dto, actor);
  }

  @Post('doctor-clinics/:id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.doctorWrite)
  @ApiOperation({
    summary: 'Stop the doctor serving this clinic',
    description: `Permission: ${PERM.doctorWrite}. Same rule as deactivating a doctor, for this clinic only.`,
  })
  @ApiOkResponse({ type: DoctorClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivateClinic(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<DoctorClinicResponseDto> {
    return this.service.setDoctorClinicActive(id, dto.version, false, actor);
  }

  @Post('doctor-clinics/:id/reactivate')
  @HttpCode(200)
  @RequirePermission(PERM.doctorWrite)
  @ApiOperation({
    summary: 'Let the doctor serve this clinic again',
    description: `Permission: ${PERM.doctorWrite}.`,
  })
  @ApiOkResponse({ type: DoctorClinicResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reactivateClinic(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<DoctorClinicResponseDto> {
    return this.service.setDoctorClinicActive(id, dto.version, true, actor);
  }
}
