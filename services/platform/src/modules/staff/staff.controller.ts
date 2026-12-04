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
  CreateStaffDto,
  StaffPageDto,
  StaffQueryDto,
  StaffResponseDto,
  UpdateStaffDto,
  VersionDto,
} from './dto/staff.dto';
import { StaffService } from './staff.service';

@ApiTags('Staff')
@ApiBearerAuth()
@Controller('staff')
export class StaffController {
  constructor(private readonly service: StaffService) {}

  @Post()
  @RequirePermission(PERM.staffWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a staff member',
    description: `Permission: ${PERM.staffWrite}. Adds a person to the staff directory (step 1 of adding a doctor; outpatient completes the clinic profile later). Writes StaffCreated. An active staff member with the same licence number gives 409 DUPLICATE.`,
  })
  @ApiCreatedResponse({ type: StaffResponseDto })
  @ApiStandardErrors(400, 401, 403, 409)
  create(
    @Body() dto: CreateStaffDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<StaffResponseDto> {
    return this.service.create(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.staffRead)
  @ApiOperation({
    summary: 'List staff',
    description: `Permission: ${PERM.staffRead}. Filters: q, staffType, active. Sort: fullNameAr, fullNameEn, staffType, createdAt.`,
  })
  @ApiOkResponse({ type: StaffPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: StaffQueryDto) {
    return this.service.list(q);
  }

  @Get(':id')
  @RequirePermission(PERM.staffRead)
  @ApiOperation({
    summary: 'Get one staff member',
    description: `Permission: ${PERM.staffRead}.`,
  })
  @ApiOkResponse({ type: StaffResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<StaffResponseDto> {
    return this.service.get(id);
  }

  @Patch(':id')
  @RequirePermission(PERM.staffWrite)
  @ApiOperation({
    summary: 'Update a staff member',
    description: `Permission: ${PERM.staffWrite}. Send only the fields to change plus "version". Send null to clear an optional field. Writes StaffUpdated.`,
  })
  @ApiOkResponse({ type: StaffResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateStaffDto,
    @CurrentActor() actor: Actor,
  ): Promise<StaffResponseDto> {
    return this.service.update(id, dto, actor);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.staffWrite)
  @ApiOperation({
    summary: 'Deactivate a staff member',
    description: `Permission: ${PERM.staffWrite}. Never deletes. The person can no longer log in and all their refresh tokens are revoked. You cannot deactivate yourself. Writes StaffDeactivated (outpatient will close future slots in integration).`,
  })
  @ApiOkResponse({ type: StaffResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<StaffResponseDto> {
    return this.service.deactivate(id, dto.version, actor);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequirePermission(PERM.staffWrite)
  @ApiOperation({
    summary: 'Reactivate a staff member',
    description: `Permission: ${PERM.staffWrite}. The login account keeps its own status; enable it separately if it was disabled. Writes StaffReactivated.`,
  })
  @ApiOkResponse({ type: StaffResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<StaffResponseDto> {
    return this.service.reactivate(id, dto.version, actor);
  }
}
