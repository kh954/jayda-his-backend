import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey, UuidParam } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { CreateRelatedPersonDto, RelatedPersonResponseDto, UpdateRelatedPersonDto } from './dto/related-persons.dto';
import { RelatedPersonsService } from './related-persons.service';

@ApiTags('Related persons')
@ApiBearerAuth()
@Controller('patients/:patientId/related-persons')
export class RelatedPersonsController {
  constructor(private readonly service: RelatedPersonsService) {}

  @Post()
  @RequirePermission(PERM.relatedPersonWrite)
  @ApiOperation({
    summary: 'Add a related person (spouse, guarantor, guardian, relative)',
    description: `Permission: ${PERM.relatedPersonWrite}. \`linkedPatientId\` is set when the person is also a patient.`,
  })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: RelatedPersonResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 422, 500)
  create(
    @Param('patientId', UuidParam()) patientId: string,
    @Body() dto: CreateRelatedPersonDto,
    @CurrentActor() actor: Actor,
    @IdempotencyKey() key?: string,
  ): Promise<RelatedPersonResponseDto> {
    return this.service.create(patientId, dto, actor, key);
  }

  @Get()
  @RequirePermission(PERM.relatedPersonRead)
  @ApiOperation({ summary: 'List the related persons of a patient', description: `Permission: ${PERM.relatedPersonRead}.` })
  @ApiOkResponse({ type: [RelatedPersonResponseDto] })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  list(@Param('patientId', UuidParam()) patientId: string): Promise<RelatedPersonResponseDto[]> {
    return this.service.list(patientId);
  }

  @Patch(':id')
  @HttpCode(200)
  @RequirePermission(PERM.relatedPersonWrite)
  @ApiOperation({ summary: 'Update a related person', description: `Permission: ${PERM.relatedPersonWrite}. Send \`version\` and only the fields to change (null clears an optional field).` })
  @ApiOkResponse({ type: RelatedPersonResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  update(
    @Param('patientId', UuidParam()) patientId: string,
    @Param('id', UuidParam()) id: string,
    @Body() dto: UpdateRelatedPersonDto,
    @CurrentActor() actor: Actor,
  ): Promise<RelatedPersonResponseDto> {
    return this.service.update(patientId, id, dto, actor);
  }
}
