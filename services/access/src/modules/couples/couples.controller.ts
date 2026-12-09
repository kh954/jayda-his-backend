import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey, UuidParam } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { CoupleQueryDto, CouplePageDto, CoupleResponseDto, CreateCoupleDto, UpdateCoupleDto } from './dto/couples.dto';
import { CouplesService } from './couples.service';

@ApiTags('Couples')
@ApiBearerAuth()
@Controller('couples')
export class CouplesController {
  constructor(private readonly service: CouplesService) {}

  @Post()
  @RequirePermission(PERM.coupleWrite)
  @ApiOperation({
    summary: 'Link a wife and a husband as a couple',
    description: `Permission: ${PERM.coupleWrite}. Both must be existing, non-merged patients: the wife FEMALE, the husband MALE. One ACTIVE couple per pair.`,
  })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: CoupleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  create(@Body() dto: CreateCoupleDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string): Promise<CoupleResponseDto> {
    return this.service.create(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.coupleRead)
  @ApiOperation({ summary: 'Search couples', description: `Permission: ${PERM.coupleRead}. Filter by patient (either partner) or status.` })
  @ApiOkResponse({ type: CouplePageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  search(@Query() query: CoupleQueryDto): Promise<CouplePageDto> {
    return this.service.search(query);
  }

  @Get(':id')
  @RequirePermission(PERM.coupleRead)
  @ApiOperation({ summary: 'Get one couple', description: `Permission: ${PERM.coupleRead}.` })
  @ApiOkResponse({ type: CoupleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  getOne(@Param('id', UuidParam()) id: string): Promise<CoupleResponseDto> {
    return this.service.getOne(id);
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission(PERM.coupleWrite)
  @ApiOperation({ summary: 'Update marriage date, infertility years or status', description: `Permission: ${PERM.coupleWrite}. Send \`version\`. The partners cannot change: end this couple (status INACTIVE) and create a new one.` })
  @ApiOkResponse({ type: CoupleResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  update(@Param('id', UuidParam()) id: string, @Body() dto: UpdateCoupleDto, @CurrentActor() actor: Actor): Promise<CoupleResponseDto> {
    return this.service.update(id, dto, actor);
  }
}
