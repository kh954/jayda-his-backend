import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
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
}
