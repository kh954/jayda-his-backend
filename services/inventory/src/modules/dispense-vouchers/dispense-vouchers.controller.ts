import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  RequirePermission,
} from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import type { AuthUser } from '../../common/guards/auth.types';
import { DispenseVouchersService } from './dispense-vouchers.service';
import {
  CancelDispenseVoucherDto,
  CreateDispenseVoucherDto,
  DispenseVoucherDto,
  IssueDispenseVoucherDto,
} from './dto/dispense-voucher.dto';

@ApiTags('Dispense vouchers')
@ApiBearerAuth()
@Controller('dispense-vouchers')
export class DispenseVouchersController {
  constructor(private readonly vouchers: DispenseVouchersService) {}

  @Post()
  @RequirePermission('inventory.dispense.create')
  @ApiOperation({
    summary: 'Create a DRAFT dispense voucher',
    description:
      'Permission: inventory.dispense.create. Idempotency-Key header required. Creates the voucher (number DV-nnnnnn from the local sequence) ' +
      'with status DRAFT and version 1, and an audit row. No stock moves until issue. Each line: item, qty in the base unit, optional batchId ' +
      '(the batch must belong to the item). Store or item inactive: 422 INVALID_STATE.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique per voucher, e.g. a UUID',
  })
  @ApiCreatedResponse({ type: DispenseVoucherDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  create(
    @Body() dto: CreateDispenseVoucherDto,
    @CurrentUser() user: AuthUser,
    @IdempotencyKey() key?: string,
  ): Promise<DispenseVoucherDto> {
    return this.vouchers.create(dto, user, key);
  }

  @Get(':id')
  @RequirePermission('inventory.dispense.create')
  @ApiOperation({
    summary: 'Get a dispense voucher with its lines',
    description:
      'Permission: inventory.dispense.create. Each line lists the batches actually taken (from stock_ledger) once the voucher is issued.',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '85558dcb-50cc-4527-8903-a725f076cdde',
  })
  @ApiOkResponse({ type: DispenseVoucherDto })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  get(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<DispenseVoucherDto> {
    return this.vouchers.get(id);
  }

  @Post(':id/issue')
  @HttpCode(200)
  @RequirePermission('inventory.dispense.issue')
  @ApiOperation({
    summary: 'Issue a DRAFT voucher: stock leaves the store',
    description:
      'Permission: inventory.dispense.issue. Idempotency-Key header required (a repeat returns the first response and writes nothing). ' +
      'Body: the version you read, and witnessStaffId when any line is controlled. In one transaction: locks the voucher, locks the batches ' +
      'in id order, picks first-expiring-first per line (expired batches skipped, batches without expiry last, or only the requested batch), ' +
      'writes one negative DISPENSE stock_ledger row per batch taken, a controlled_drug_log row per controlled pick, sets ISSUED (issuer = token staffId, ' +
      'version + 1), writes the audit row and the ItemDispensed event. Phase 1 does not check item.deductTrigger. ' +
      'Errors: 409 VERSION_STALE / IDEMPOTENCY_MISMATCH, 422 INVALID_STATE, INSUFFICIENT_STOCK, BATCH_EXPIRED, CONTROLLED_WITNESS_REQUIRED.',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '85558dcb-50cc-4527-8903-a725f076cdde',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique per issue attempt, e.g. a UUID',
  })
  @ApiOkResponse({
    type: DispenseVoucherDto,
    description: 'The voucher, status ISSUED, with the batches picked per line',
  })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  issue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: IssueDispenseVoucherDto,
    @CurrentUser() user: AuthUser,
    @IdempotencyKey() key?: string,
  ): Promise<DispenseVoucherDto> {
    return this.vouchers.issue(id, dto, user, key);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('inventory.dispense.issue')
  @ApiOperation({
    summary: 'Cancel a dispense voucher',
    description:
      'Permission: inventory.dispense.issue. Body: the version you read, a mandatory reason, and witnessStaffId when an ISSUED voucher has a controlled line. ' +
      'DRAFT: becomes CANCELLED, no stock moves. ISSUED: every DISPENSE ledger row of the voucher gets a reversal row (reason DISPENSE, positive qty, ' +
      "ref_type 'dispense_voucher_cancel', ref_id = the line id, reversal_of = the original row), so the stock goes back to the same batches; " +
      'controlled reversals get a controlled_drug_log row; then CANCELLED. Version + 1, audit row. ' +
      'No outbox event yet (DispenseVoucherCancelled is OPEN in the decisions log). Any other status: 422 INVALID_STATE. Stale version: 409 VERSION_STALE.',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '85558dcb-50cc-4527-8903-a725f076cdde',
  })
  @ApiOkResponse({
    type: DispenseVoucherDto,
    description: 'The voucher, status CANCELLED; picks show reversed = true',
  })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CancelDispenseVoucherDto,
    @CurrentUser() user: AuthUser,
  ): Promise<DispenseVoucherDto> {
    return this.vouchers.cancel(id, dto, user);
  }
}
