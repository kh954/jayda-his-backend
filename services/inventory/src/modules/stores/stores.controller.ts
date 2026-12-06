import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  RequirePermission,
} from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import type { AuthUser } from '../../common/guards/auth.types';
import { PageDto } from '../../common/dto/pagination.dto';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import {
  CreateStoreDto,
  StoreDto,
  StoreListQueryDto,
  StorePageDto,
} from './dto/store.dto';
import { StoresService } from './stores.service';

@ApiTags('Stores')
@ApiBearerAuth()
@Controller('stores')
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  @Get()
  @RequirePermission('inventory.stock.read')
  @ApiOperation({
    summary: 'List stores',
    description:
      'Permission: inventory.stock.read. Filters: storeType, active. Paged (pageSize max 100), ordered by name.',
  })
  @ApiOkResponse({ type: StorePageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  list(@Query() q: StoreListQueryDto): Promise<PageDto<StoreDto>> {
    return this.stores.list(q);
  }

  @Post()
  @RequirePermission('inventory.store.write')
  @ApiOperation({
    summary: 'Create a store',
    description:
      'Permission: inventory.store.write. Idempotency-Key header required. Types: MAIN, PHARMACY, OR, FLOOR, NURSERY. ' +
      'Name unique among stores, ignoring case (409 DUPLICATE). parentStoreId must exist (404) and be active (422 INVALID_STATE). Writes an audit row.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique per store creation, e.g. a UUID',
  })
  @ApiCreatedResponse({ type: StoreDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  create(
    @Body() dto: CreateStoreDto,
    @CurrentUser() user: AuthUser,
    @IdempotencyKey() key?: string,
  ): Promise<StoreDto> {
    return this.stores.create(dto, user, key);
  }
}
