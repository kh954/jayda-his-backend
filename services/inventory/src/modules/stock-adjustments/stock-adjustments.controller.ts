import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  RequirePermission,
} from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import type { AuthUser } from '../../common/guards/auth.types';
import {
  CreateStockAdjustmentDto,
  StockAdjustmentDto,
} from './dto/stock-adjustment.dto';
import { StockAdjustmentsService } from './stock-adjustments.service';

@ApiTags('Stock')
@ApiBearerAuth()
@Controller('stock-adjustments')
export class StockAdjustmentsController {
  constructor(private readonly adjustments: StockAdjustmentsService) {}

  @Post()
  @RequirePermission('inventory.stock.adjust')
  @ApiOperation({
    summary: 'Adjust the stock of one batch in one store',
    description:
      'Permission: inventory.stock.adjust. Idempotency-Key header required. Writes one stock_ledger row with reason ADJUST ' +
      '(ref_type stock_adjustment, note = reasonNote, unit cost = the batch cost) and an audit row, in one transaction. ' +
      'reasonNote is mandatory; qtyDelta is a signed decimal string, not 0 (400). Controlled items need witnessStaffId ' +
      '(422 CONTROLLED_WITNESS_REQUIRED) and get a controlled_drug_log row. A negative qtyDelta locks the batch and cannot make ' +
      'its balance in the store negative (422 INSUFFICIENT_STOCK). Store inactive: 422 INVALID_STATE. No outbox event in phase 1.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique per adjustment, e.g. a UUID',
  })
  @ApiCreatedResponse({ type: StockAdjustmentDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  create(
    @Body() dto: CreateStockAdjustmentDto,
    @CurrentUser() user: AuthUser,
    @IdempotencyKey() key?: string,
  ): Promise<StockAdjustmentDto> {
    return this.adjustments.create(dto, user, key);
  }
}
