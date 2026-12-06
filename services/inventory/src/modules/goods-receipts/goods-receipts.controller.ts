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
  CreateGoodsReceiptDto,
  GoodsReceiptDto,
} from './dto/goods-receipt.dto';
import { GoodsReceiptsService } from './goods-receipts.service';

@ApiTags('Goods receipts')
@ApiBearerAuth()
@Controller('goods-receipts')
export class GoodsReceiptsController {
  constructor(private readonly receipts: GoodsReceiptsService) {}

  @Post()
  @RequirePermission('inventory.receive')
  @ApiOperation({
    summary: 'Receive goods into a store',
    description:
      'Permission: inventory.receive. Idempotency-Key header required (a repeat returns the first response and writes nothing). ' +
      'In one transaction: creates the batch or reuses it (an existing batch must have the same expiry, else 422 BATCH_EXPIRY_MISMATCH), ' +
      'writes the receipt (number GR-nnnnnn), its lines, one RECEIPT stock_ledger row per line, a controlled_drug_log row per controlled line, ' +
      'an audit row and the StockReceived outbox event. Items that need a batch or an expiry must send batchNo / expiryDate (400 otherwise); ' +
      'other items go into their DEFAULT batch. A batch that is already expired is refused (422 BATCH_EXPIRED). ' +
      'Controlled items need witnessStaffId (422 CONTROLLED_WITNESS_REQUIRED). Supplier, store or item inactive: 422 INVALID_STATE.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique per receipt, e.g. a UUID',
  })
  @ApiCreatedResponse({ type: GoodsReceiptDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  create(
    @Body() dto: CreateGoodsReceiptDto,
    @CurrentUser() user: AuthUser,
    @IdempotencyKey() key?: string,
  ): Promise<GoodsReceiptDto> {
    return this.receipts.create(dto, user, key);
  }
}
