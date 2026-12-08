import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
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
import { PageDto } from '../../common/dto/pagination.dto';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import type { AuthUser } from '../../common/guards/auth.types';
import {
  ItemDetailDto,
  ItemDto,
  ItemListQueryDto,
  ItemPageDto,
} from './dto/item.dto';
import { CreateItemDto, UpdateItemDto } from './dto/item-write.dto';
import { UOM_LIST } from './item-rules';
import { ItemsService } from './items.service';

@ApiTags('Items')
@ApiBearerAuth()
@Controller('items')
export class ItemsController {
  constructor(private readonly items: ItemsService) {}

  @Get()
  @RequirePermission('inventory.item.read')
  @ApiOperation({
    summary: 'List items',
    description:
      'Permission: inventory.item.read. `q` searches code, legacy code, Arabic and English name, generic name (contains, case-insensitive) and matches a barcode exactly. ' +
      'Filters: category, familyId, controlled, active. Paged (pageSize max 100), sort by code (default), nameEn, nameAr, createdAt.',
  })
  @ApiOkResponse({ type: ItemPageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  list(@Query() q: ItemListQueryDto): Promise<PageDto<ItemDto>> {
    return this.items.list(q);
  }

  @Get('by-barcode/:barcode')
  @RequirePermission('inventory.item.read')
  @ApiOperation({
    summary: 'Find an item by barcode',
    description:
      'Permission: inventory.item.read. Exact match on an active barcode (tablets, scanners). Same body as GET /items/{id}. 404 when no active barcode matches.',
  })
  @ApiParam({ name: 'barcode', example: '6220000000011' })
  @ApiOkResponse({ type: ItemDetailDto })
  @ApiStandardErrors(401, 403, 404, 500)
  byBarcode(@Param('barcode') barcode: string): Promise<ItemDetailDto> {
    return this.items.getByBarcode(barcode);
  }

  @Get(':id')
  @RequirePermission('inventory.item.read')
  @ApiOperation({
    summary: 'Get one item',
    description:
      'Permission: inventory.item.read. Includes the family, active barcodes and active unit conversions.',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @ApiOkResponse({ type: ItemDetailDto })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<ItemDetailDto> {
    return this.items.get(id);
  }

  @Post()
  @RequirePermission('inventory.item.write')
  @ApiOperation({
    summary: 'Create an item',
    description:
      'Permission: inventory.item.write. Idempotency-Key header required. Code is unique (409 DUPLICATE). ' +
      `baseUom must be one of ${UOM_LIST.join(', ')}. Triggers default by category: DRUG and ANESTHETIC -> DISPENSE, SUPPLY, DISINFECTANT, IMPLANT, REAGENT -> USAGE. ` +
      'A controlled item must require a batch, and an item that requires an expiry must require a batch (400 otherwise); requiresBatch defaults to true for both. ' +
      'Unknown familyId: 404. Writes an audit row. Returns version 1.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique per item creation, e.g. a UUID',
  })
  @ApiCreatedResponse({ type: ItemDetailDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 500)
  create(
    @Body() dto: CreateItemDto,
    @CurrentUser() user: AuthUser,
    @IdempotencyKey() key?: string,
  ): Promise<ItemDetailDto> {
    return this.items.create(dto, user, key);
  }

  @Patch(':id')
  @RequirePermission('inventory.item.write')
  @ApiOperation({
    summary: 'Update an item',
    description:
      'Permission: inventory.item.write. Send `version` and only the fields that change. Stale version: 409 VERSION_STALE. ' +
      'Code and baseUom cannot change once the item has any stock_ledger row: 422 ITEM_HAS_STOCK_MOVEMENTS. New code already used: 409 DUPLICATE. ' +
      'Same tracking rules as create (400). Nothing changes: 422 NOTHING_TO_UPDATE. Deactivate with active=false (no hard deletes). Returns version + 1.',
  })
  @ApiParam({
    name: 'id',
    format: 'uuid',
    example: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  })
  @ApiOkResponse({ type: ItemDetailDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateItemDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ItemDetailDto> {
    return this.items.update(id, dto, user);
  }
}
