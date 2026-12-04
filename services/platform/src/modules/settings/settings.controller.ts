import {
  Body,
  Controller,
  Get,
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
  CreateReferenceCodeDto,
  ReferenceCodePageDto,
  ReferenceCodeQueryDto,
  ReferenceCodeResponseDto,
  ReferenceSystemDto,
  SettingPageDto,
  SettingQueryDto,
  SettingResponseDto,
  UpdateReferenceCodeDto,
  UpsertSettingDto,
} from './dto/settings.dto';
import { SettingsService } from './settings.service';

@ApiTags('Hospital settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly service: SettingsService) {}

  @Get()
  @RequirePermission(PERM.settingRead)
  @ApiOperation({
    summary: 'List hospital settings',
    description: `Permission: ${PERM.settingRead}. Filter prefix (e.g. "discharge."). Sort: key, updatedAt.`,
  })
  @ApiOkResponse({ type: SettingPageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: SettingQueryDto) {
    return this.service.list(q);
  }

  @Get(':key')
  @RequirePermission(PERM.settingRead)
  @ApiOperation({
    summary: 'Get one setting',
    description: `Permission: ${PERM.settingRead}.`,
  })
  @ApiOkResponse({ type: SettingResponseDto })
  @ApiStandardErrors(401, 403, 404)
  get(@Param('key') key: string): Promise<SettingResponseDto> {
    return this.service.get(key);
  }

  @Put(':key')
  @RequirePermission(PERM.settingWrite)
  @ApiOperation({
    summary: 'Create or change a setting',
    description: `Permission: ${PERM.settingWrite}. Key: lower snake case, optionally dotted. Changing an existing key needs "version". The old and new values are kept in the audit log.`,
  })
  @ApiOkResponse({ type: SettingResponseDto })
  @ApiStandardErrors(400, 401, 403, 409, 422)
  upsert(
    @Param('key') key: string,
    @Body() dto: UpsertSettingDto,
    @CurrentActor() actor: Actor,
  ): Promise<SettingResponseDto> {
    return this.service.upsert(key, dto, actor);
  }
}

@ApiTags('Reference codes')
@ApiBearerAuth()
@Controller('reference-codes')
export class ReferenceCodesController {
  constructor(private readonly service: SettingsService) {}

  @Post()
  @RequirePermission(PERM.referenceCodeWrite)
  @ApiIdempotencyKey()
  @ApiOperation({
    summary: 'Add a reference code',
    description: `Permission: ${PERM.referenceCodeWrite}. Unique per system (409 DUPLICATE). Code stored in upper case.`,
  })
  @ApiCreatedResponse({ type: ReferenceCodeResponseDto })
  @ApiStandardErrors(400, 401, 403, 409)
  create(
    @Body() dto: CreateReferenceCodeDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<ReferenceCodeResponseDto> {
    return this.service.createCode(dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.referenceCodeRead)
  @ApiOperation({
    summary: 'Search reference codes',
    description: `Permission: ${PERM.referenceCodeRead}. Filters system, q, active. Sort: system, code, nameAr.`,
  })
  @ApiOkResponse({ type: ReferenceCodePageDto })
  @ApiStandardErrors(400, 401, 403)
  list(@Query() q: ReferenceCodeQueryDto) {
    return this.service.listCodes(q);
  }

  @Get('systems')
  @RequirePermission(PERM.referenceCodeRead)
  @ApiOperation({
    summary: 'List code systems with counts',
    description: `Permission: ${PERM.referenceCodeRead}.`,
  })
  @ApiOkResponse({ type: [ReferenceSystemDto] })
  @ApiStandardErrors(401, 403)
  systems(): Promise<ReferenceSystemDto[]> {
    return this.service.systems();
  }

  @Get(':id')
  @RequirePermission(PERM.referenceCodeRead)
  @ApiOperation({
    summary: 'Get a reference code',
    description: `Permission: ${PERM.referenceCodeRead}.`,
  })
  @ApiOkResponse({ type: ReferenceCodeResponseDto })
  @ApiStandardErrors(400, 401, 403, 404)
  get(@Param('id', UuidParam()) id: string): Promise<ReferenceCodeResponseDto> {
    return this.service.getCode(id);
  }

  @Patch(':id')
  @RequirePermission(PERM.referenceCodeWrite)
  @ApiOperation({
    summary: 'Rename, retire or reactivate a code',
    description: `Permission: ${PERM.referenceCodeWrite}. System and code cannot change. Retire with active=false (never deleted).`,
  })
  @ApiOkResponse({ type: ReferenceCodeResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422)
  update(
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateReferenceCodeDto,
    @CurrentActor() actor: Actor,
  ): Promise<ReferenceCodeResponseDto> {
    return this.service.updateCode(id, dto, actor);
  }
}
