import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey, UuidParam } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { VersionDto } from '../../common/dto/version.dto';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { CreateVisitDto, VisitPageDto, VisitQueryDto, VisitResponseDto } from './dto/visits.dto';
import { VisitsService } from './visits.service';

@ApiTags('Visits')
@ApiBearerAuth()
@Controller('visits')
export class VisitsController {
  constructor(private readonly service: VisitsService) {}

  @Post()
  @RequirePermission(PERM.visitWrite)
  @ApiOperation({
    summary: 'Open a visit',
    description: `Permission: ${PERM.visitWrite}. Writes the VisitOpened event. The outpatient visit is normally opened by the PatientCheckedIn event later; this endpoint is for reception and tests.`,
  })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: VisitResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  open(@Body() dto: CreateVisitDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string): Promise<VisitResponseDto> {
    return this.service.open(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.visitRead)
  @ApiOperation({ summary: 'Search visits', description: `Permission: ${PERM.visitRead}. Newest first.` })
  @ApiOkResponse({ type: VisitPageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  search(@Query() query: VisitQueryDto): Promise<VisitPageDto> {
    return this.service.search(query);
  }

  @Get(':id')
  @RequirePermission(PERM.visitRead)
  @ApiOperation({ summary: 'Get one visit', description: `Permission: ${PERM.visitRead}.` })
  @ApiOkResponse({ type: VisitResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  getOne(@Param('id', UuidParam()) id: string): Promise<VisitResponseDto> {
    return this.service.getOne(id);
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission(PERM.visitWrite)
  @ApiOperation({ summary: 'Close a visit', description: `Permission: ${PERM.visitWrite}. Refused (422 HAS_ACTIVE_STAY) while a stay of the visit is not departed or cancelled.` })
  @ApiOkResponse({ type: VisitResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  close(@Param('id', UuidParam()) id: string, @Body() dto: VersionDto, @CurrentActor() actor: Actor): Promise<VisitResponseDto> {
    return this.service.close(id, dto.version, actor);
  }
}
