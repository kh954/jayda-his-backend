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
import { BreakGlassService } from './break-glass.service';
import {
  BreakGlassCheckQueryDto,
  BreakGlassCheckResponseDto,
  BreakGlassPageDto,
  BreakGlassQueryDto,
  BreakGlassResponseDto,
  CreateBreakGlassDto,
  EndBreakGlassDto,
  ReviewBreakGlassDto,
} from './dto/break-glass.dto';

@ApiTags('Break-glass access')
@ApiBearerAuth()
@Controller('break-glass-grants')
export class BreakGlassController {
  constructor(private readonly service: BreakGlassService) {}

  @Post()
  @RequirePermission(PERM.breakGlassRequest)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Request emergency access to a patient (for yourself)',
    description: `Permission: ${PERM.breakGlassRequest}. Takes effect at once, is time-limited (max BREAK_GLASS_MAX_MINUTES) and is reviewed later. One active grant per user and patient (409 DUPLICATE). 422 reasons: DURATION_TOO_LONG, UNKNOWN_USER, INVALID_STATE. Writes BreakGlassGranted.`,
  })
  @ApiCreatedResponse({ type: BreakGlassResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  create(
    @Body() dto: CreateBreakGlassDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<BreakGlassResponseDto> {
    return this.service.create(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.breakGlassRead)
  @ApiOperation({
    summary: 'List break-glass grants',
    description: `Permission: ${PERM.breakGlassRead}. Filters userId, patientId, active, reviewed (reviewed=false is the review queue). Sort: grantedAt, expiresAt.`,
  })
  @ApiOkResponse({ type: BreakGlassPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: BreakGlassQueryDto) {
    return this.service.list(q);
  }

  @Get('check')
  @RequirePermission(PERM.breakGlassRead)
  @ApiOperation({
    summary: 'Does a user have active emergency access to a patient?',
    description: `Permission: ${PERM.breakGlassRead}. Meant for the other services in the integration phase.`,
  })
  @ApiOkResponse({ type: BreakGlassCheckResponseDto })
  @ApiStandardErrors(400, 401, 403)
  check(
    @Query() q: BreakGlassCheckQueryDto,
  ): Promise<BreakGlassCheckResponseDto> {
    return this.service.check(q.userId, q.patientId);
  }

  @Get(':id')
  @RequirePermission(PERM.breakGlassRead)
  @ApiOperation({
    summary: 'Get a break-glass grant',
    description: `Permission: ${PERM.breakGlassRead}.`,
  })
  @ApiOkResponse({ type: BreakGlassResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<BreakGlassResponseDto> {
    return this.service.get(id);
  }

  @Post(':id/review')
  @HttpCode(200)
  @RequirePermission(PERM.breakGlassReview)
  @ApiOperation({
    summary: 'Review a grant after the fact',
    description: `Permission: ${PERM.breakGlassReview}. You cannot review your own grant. Only once.`,
  })
  @ApiOkResponse({ type: BreakGlassResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  review(
    @Param('id', UuidParam()) id: string,
    @Body() dto: ReviewBreakGlassDto,
    @CurrentActor() actor: Actor,
  ): Promise<BreakGlassResponseDto> {
    return this.service.review(id, dto, actor);
  }

  @Post(':id/end')
  @HttpCode(200)
  @RequirePermission(PERM.breakGlassRequest)
  @ApiOperation({
    summary: 'End a grant early',
    description: `Permission: ${PERM.breakGlassRequest}. Only the holder, or a user who also has ${PERM.breakGlassReview}.`,
  })
  @ApiOkResponse({ type: BreakGlassResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  end(
    @Param('id', UuidParam()) id: string,
    @Body() dto: EndBreakGlassDto,
    @CurrentActor() actor: Actor,
  ): Promise<BreakGlassResponseDto> {
    return this.service.end(id, dto.version, actor);
  }
}
