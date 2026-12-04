import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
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
import { VersionDto } from '../staff/dto/staff.dto';
import {
  CreatePermissionDto,
  CreateRoleDto,
  PermissionPageDto,
  PermissionQueryDto,
  PermissionResponseDto,
  RolePageDto,
  RoleQueryDto,
  RoleResponseDto,
  SetRolePermissionsDto,
  UpdateRoleDto,
} from './dto/roles.dto';
import { RolesService } from './roles.service';

@ApiTags('Permissions')
@ApiBearerAuth()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly service: RolesService) {}

  @Post()
  @RequirePermission(PERM.roleWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Register a permission code',
    description: `Permission: ${PERM.roleWrite}. Each service's codes (e.g. inventory.item.read) are registered here so roles can include them. Codes are never deleted.`,
  })
  @ApiCreatedResponse({ type: PermissionResponseDto })
  @ApiStandardErrors(400, 401, 403, 409)
  create(
    @Body() dto: CreatePermissionDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<PermissionResponseDto> {
    return this.service.createPermission(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.roleRead)
  @ApiOperation({
    summary: 'List permission codes',
    description: `Permission: ${PERM.roleRead}. Filter q (code or description). Sort: code, createdAt.`,
  })
  @ApiOkResponse({ type: PermissionPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: PermissionQueryDto) {
    return this.service.listPermissions(q);
  }
}

@ApiTags('Roles')
@ApiBearerAuth()
@Controller('roles')
export class RolesController {
  constructor(private readonly service: RolesService) {}

  @Post()
  @RequirePermission(PERM.roleWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a role',
    description: `Permission: ${PERM.roleWrite}. Optional initial permission codes; unknown codes give 422 UNKNOWN_PERMISSION.`,
  })
  @ApiCreatedResponse({ type: RoleResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  create(
    @Body() dto: CreateRoleDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<RoleResponseDto> {
    return this.service.createRole(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.roleRead)
  @ApiOperation({
    summary: 'List roles',
    description: `Permission: ${PERM.roleRead}. Filters q, active. Sort: code, name, createdAt.`,
  })
  @ApiOkResponse({ type: RolePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: RoleQueryDto) {
    return this.service.listRoles(q);
  }

  @Get(':id')
  @RequirePermission(PERM.roleRead)
  @ApiOperation({
    summary: 'Get a role with its permission codes',
    description: `Permission: ${PERM.roleRead}.`,
  })
  @ApiOkResponse({ type: RoleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<RoleResponseDto> {
    return this.service.getRole(id);
  }

  @Patch(':id')
  @RequirePermission(PERM.roleWrite)
  @ApiOperation({
    summary: 'Rename or describe a role',
    description: `Permission: ${PERM.roleWrite}. The code cannot change.`,
  })
  @ApiOkResponse({ type: RoleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateRoleDto,
    @CurrentActor() actor: Actor,
  ): Promise<RoleResponseDto> {
    return this.service.updateRole(id, dto, actor);
  }

  @Put(':id/permissions')
  @RequirePermission(PERM.roleWrite)
  @ApiOperation({
    summary: 'Replace the permission list of a role',
    description: `Permission: ${PERM.roleWrite}. Send the complete list. Users receive the change at their next login or token refresh. PLATFORM_ADMIN must keep ${PERM.roleWrite} and ${PERM.userWrite} (422 LOCKOUT_PREVENTED).`,
  })
  @ApiOkResponse({ type: RoleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  setPermissions(
    @Param('id', UuidParam()) id: string,
    @Body() dto: SetRolePermissionsDto,
    @CurrentActor() actor: Actor,
  ): Promise<RoleResponseDto> {
    return this.service.setPermissions(id, dto, actor);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermission(PERM.roleWrite)
  @ApiOperation({
    summary: 'Deactivate a role',
    description: `Permission: ${PERM.roleWrite}. An inactive role grants nothing. System roles cannot be deactivated (422 SYSTEM_ROLE).`,
  })
  @ApiOkResponse({ type: RoleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  deactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<RoleResponseDto> {
    return this.service.setActive(id, dto.version, false, actor);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @RequirePermission(PERM.roleWrite)
  @ApiOperation({
    summary: 'Reactivate a role',
    description: `Permission: ${PERM.roleWrite}.`,
  })
  @ApiOkResponse({ type: RoleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  reactivate(
    @Param('id', UuidParam()) id: string,
    @Body() dto: VersionDto,
    @CurrentActor() actor: Actor,
  ): Promise<RoleResponseDto> {
    return this.service.setActive(id, dto.version, true, actor);
  }
}
