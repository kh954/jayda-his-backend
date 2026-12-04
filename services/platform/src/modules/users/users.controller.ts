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
import {
  CreateUserDto,
  ResetPasswordDto,
  SetUserRolesDto,
  SetUserStatusDto,
  UserPageDto,
  UserQueryDto,
  UserResponseDto,
} from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly service: UsersService) {}

  @Post()
  @RequirePermission(PERM.userWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Create a login account for a staff member',
    description: `Permission: ${PERM.userWrite}. Staff must exist and be active, and have no account yet. Username is stored in lower case and is unique. Password rule: 8+ characters, a letter and a digit, not containing the username (422 WEAK_PASSWORD). Roles must exist and be active.`,
  })
  @ApiCreatedResponse({ type: UserResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  create(
    @Body() dto: CreateUserDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<UserResponseDto> {
    return this.service.create(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.userRead)
  @ApiOperation({
    summary: 'List user accounts',
    description: `Permission: ${PERM.userRead}. Filters q, status, roleCode. Sort: username, status, createdAt, lastLoginAt.`,
  })
  @ApiOkResponse({ type: UserPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: UserQueryDto) {
    return this.service.list(q);
  }

  @Get(':id')
  @RequirePermission(PERM.userRead)
  @ApiOperation({
    summary: 'Get a user account',
    description: `Permission: ${PERM.userRead}. The password hash is never returned.`,
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<UserResponseDto> {
    return this.service.get(id);
  }

  @Patch(':id/status')
  @RequirePermission(PERM.userWrite)
  @ApiOperation({
    summary: 'Lock, disable or re-enable an account',
    description: `Permission: ${PERM.userWrite}. LOCKED and DISABLED revoke all refresh tokens. Not allowed on your own account, or on the last active PLATFORM_ADMIN (422 LOCKOUT_PREVENTED).`,
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  setStatus(
    @Param('id', UuidParam()) id: string,
    @Body() dto: SetUserStatusDto,
    @CurrentActor() actor: Actor,
  ): Promise<UserResponseDto> {
    return this.service.setStatus(id, dto, actor);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @RequirePermission(PERM.userWrite)
  @ApiOperation({
    summary: 'Reset a user password (admin)',
    description: `Permission: ${PERM.userWrite}. Ends all the user's sessions. For your own password use POST /auth/change-password.`,
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  resetPassword(
    @Param('id', UuidParam()) id: string,
    @Body() dto: ResetPasswordDto,
    @CurrentActor() actor: Actor,
  ): Promise<UserResponseDto> {
    return this.service.resetPassword(id, dto, actor);
  }

  @Put(':id/roles')
  @RequirePermission(PERM.userWrite)
  @ApiOperation({
    summary: 'Replace the roles of a user',
    description: `Permission: ${PERM.userWrite}. Complete list. Takes effect at the next login or refresh. Not on yourself.`,
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  setRoles(
    @Param('id', UuidParam()) id: string,
    @Body() dto: SetUserRolesDto,
    @CurrentActor() actor: Actor,
  ): Promise<UserResponseDto> {
    return this.service.setRoles(id, dto, actor);
  }
}
