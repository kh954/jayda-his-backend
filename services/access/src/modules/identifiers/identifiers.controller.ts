import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey, UuidParam } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { CreateIdentifierDto, IdentifierResponseDto, UpdateIdentifierDto } from './dto/identifiers.dto';
import { IdentifiersService } from './identifiers.service';

@ApiTags('Patient identifiers')
@ApiBearerAuth()
@Controller('patients/:patientId/identifiers')
export class IdentifiersController {
  constructor(private readonly service: IdentifiersService) {}

  @Post()
  @RequirePermission(PERM.identifierWrite)
  @ApiOperation({
    summary: 'Add a legacy identifier to a patient',
    description: `Permission: ${PERM.identifierWrite}. BlueSoft card, paper file number, passport or other. The value is unique inside its system (409 DUPLICATE).`,
  })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: IdentifierResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  create(
    @Param('patientId', UuidParam()) patientId: string,
    @Body() dto: CreateIdentifierDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<IdentifierResponseDto> {
    return this.service.create(patientId, dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.identifierRead)
  @ApiOperation({ summary: 'List the identifiers of a patient', description: `Permission: ${PERM.identifierRead}. A patient has only a few, so the answer is a plain list.` })
  @ApiOkResponse({ type: [IdentifierResponseDto] })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  list(@Param('patientId', UuidParam()) patientId: string): Promise<IdentifierResponseDto[]> {
    return this.service.list(patientId);
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission(PERM.identifierWrite)
  @ApiOperation({ summary: 'Correct the value of an identifier', description: `Permission: ${PERM.identifierWrite}. Send the \`version\` you read. 409 VERSION_STALE or DUPLICATE.` })
  @ApiOkResponse({ type: IdentifierResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  update(
    @Param('patientId', UuidParam()) patientId: string,
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateIdentifierDto,
    @CurrentActor() actor: Actor,
  ): Promise<IdentifierResponseDto> {
    return this.service.update(patientId, id, dto, actor);
  }
}
