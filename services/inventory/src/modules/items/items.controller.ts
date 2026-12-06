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
import {
  ItemDetailDto,
  ItemDto,
  ItemListQueryDto,
  ItemPageDto,
} from './dto/item.dto';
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
}
