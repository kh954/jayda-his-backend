import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { PageDto } from '../../common/dto/pagination.dto';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { StockBalanceDto, StockBalanceQueryDto } from './dto/stock-balance.dto';
import {
  StockLedgerEntryDto,
  StockLedgerPageDto,
  StockLedgerQueryDto,
} from './dto/stock-ledger.dto';
import {
  BatchDto,
  BatchListQueryDto,
  BatchPageDto,
  BatchSuggestionDto,
  BatchSuggestionQueryDto,
  ItemStockDto,
} from './dto/stock-queries.dto';
import { StockService } from './stock.service';

@ApiTags('Stock')
@ApiBearerAuth()
@Controller()
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get('stock-balances')
  @RequirePermission('inventory.stock.read')
  @ApiOperation({
    summary: 'Stock balances per store, item and batch',
    description:
      'Permission: inventory.stock.read. Stock is never stored: each row is the sum of stock_ledger.qty_delta for one store, item and batch. ' +
      'Rows whose sum is 0 are left out. Ordered by store, item code, expiry (no expiry last). Not paged (one row per batch held).',
  })
  @ApiOkResponse({ type: [StockBalanceDto] })
  @ApiStandardErrors(400, 401, 403, 500)
  balances(@Query() q: StockBalanceQueryDto): Promise<StockBalanceDto[]> {
    return this.stock.listBalances(q);
  }

  @Get('stock-ledger')
  @RequirePermission('inventory.stock.read')
  @ApiOperation({
    summary: 'Stock ledger entries (append-only)',
    description:
      'Permission: inventory.stock.read. Every stock movement, newest first. Filter by store, item, batch, reason, source line (refId) and event time. Paged (pageSize max 100).',
  })
  @ApiOkResponse({ type: StockLedgerPageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  ledger(
    @Query() q: StockLedgerQueryDto,
  ): Promise<PageDto<StockLedgerEntryDto>> {
    return this.stock.listLedger(q);
  }

  @Get('items/:id/stock')
  @RequirePermission('inventory.stock.read')
  @ApiOperation({
    summary: 'Stock of one item, per store and per batch',
    description:
      'Permission: inventory.stock.read. Sums of stock_ledger for the item, grouped by store, then by batch (expired batches included and flagged). ' +
      'totalQty counts everything held; usableQty leaves expired batches out. 404 if the item does not exist.',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @ApiOkResponse({ type: ItemStockDto })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  itemStock(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ItemStockDto> {
    return this.stock.itemStock(id);
  }

  @Get('batches')
  @RequirePermission('inventory.stock.read')
  @ApiOperation({
    summary: 'List batches',
    description:
      'Permission: inventory.stock.read. Without storeId: every batch, qty = balance in all stores. With storeId: only batches held in that store, qty = balance there. ' +
      'expiringWithinDays keeps batches expiring within N days; expired batches are left out unless includeExpired=true. Ordered by expiry (no expiry last). Paged.',
  })
  @ApiOkResponse({ type: BatchPageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  batches(@Query() q: BatchListQueryDto): Promise<PageDto<BatchDto>> {
    return this.stock.listBatches(q);
  }

  @Get('batch-suggestions')
  @RequirePermission('inventory.stock.read')
  @ApiOperation({
    summary: 'Suggest batches for a quantity (first-expiring-first)',
    description:
      'Permission: inventory.stock.read. Runs the same pick as dispense issue on the current balances of the item in the store: expired batches skipped, ' +
      'earliest expiry first, batches without expiry last. Changes nothing and locks nothing. Not enough usable stock: 422 INSUFFICIENT_STOCK ' +
      '(only expired stock: 422 BATCH_EXPIRED). Unknown item or store: 404.',
  })
  @ApiOkResponse({ type: BatchSuggestionDto })
  @ApiStandardErrors(400, 401, 403, 404, 422, 500)
  suggestions(
    @Query() q: BatchSuggestionQueryDto,
  ): Promise<BatchSuggestionDto> {
    return this.stock.suggest(q);
  }
}
