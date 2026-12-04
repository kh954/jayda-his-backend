import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { AuditService } from './audit.service';
import {
  AuditPageDto,
  AuditQueryDto,
  AuditVerifyResponseDto,
  LoginAttemptPageDto,
  LoginAttemptQueryDto,
} from './dto/audit.dto';

@ApiTags('Audit')
@ApiBearerAuth()
@Controller()
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get('audit-events')
  @RequirePermission(PERM.auditRead)
  @ApiOperation({
    summary: "Search the platform's audit log",
    description: `Permission: ${PERM.auditRead}. Filters resourceType, resourceId, actorUserId, patientId, action, outcome, from, to. Sort: at, action. Each search is itself audited (AUDIT_LOG_VIEWED).`,
  })
  @ApiOkResponse({ type: AuditPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: AuditQueryDto, @CurrentActor() actor: Actor) {
    return this.service.list(q, actor);
  }

  @Get('audit-events/verify')
  @RequirePermission(PERM.auditRead)
  @ApiOperation({
    summary: 'Verify the tamper-evident hash chain',
    description: `Permission: ${PERM.auditRead}. Recomputes every hash and checks every link.`,
  })
  @ApiOkResponse({ type: AuditVerifyResponseDto })
  @ApiStandardErrors(401, 403)
  verify(): Promise<AuditVerifyResponseDto> {
    return this.service.verify();
  }

  @Get('login-attempts')
  @RequirePermission(PERM.auditRead)
  @ApiOperation({
    summary: 'Login attempts',
    description: `Permission: ${PERM.auditRead}. Filters username, outcome, from, to. Sort: at, username.`,
  })
  @ApiOkResponse({ type: LoginAttemptPageDto })
  @ApiStandardErrors(400, 401, 403)
  loginAttempts(@Query() q: LoginAttemptQueryDto) {
    return this.service.loginAttempts(q);
  }
}
