import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { MergeLogPageDto, MergeLogQueryDto, MergePatientsDto, MergeResultDto } from './dto/patient-merge.dto';
import { PatientMergeService } from './patient-merge.service';

@ApiTags('Patient merge')
@ApiBearerAuth()
@Controller()
export class PatientMergeController {
  constructor(private readonly service: PatientMergeService) {}

  @Post('patients/merge')
  @HttpCode(200)
  @RequirePermission(PERM.patientMerge)
  @ApiOperation({
    summary: 'Merge a duplicate patient into the real record',
    description: `Permission: ${PERM.patientMerge}. Moves identifiers, related persons and visits to the kept patient, marks the duplicate MERGED, writes a log with a full snapshot, and writes PatientMerged. Blocked (422 MERGE_BLOCKED) while the duplicate has an open visit or an active couple.`,
  })
  @ApiIdempotencyKey()
  @ApiOkResponse({ type: MergeResultDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  merge(@Body() dto: MergePatientsDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string) {
    return this.service.merge(dto, actor, key);
  }

  @Get('patient-merges')
  @RequirePermission(PERM.patientMerge)
  @ApiOperation({ summary: 'The merge log', description: `Permission: ${PERM.patientMerge}. Newest first. Each row keeps a snapshot of the duplicate as it was.` })
  @ApiOkResponse({ type: MergeLogPageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  list(@Query() query: MergeLogQueryDto) {
    return this.service.list(query);
  }
}
