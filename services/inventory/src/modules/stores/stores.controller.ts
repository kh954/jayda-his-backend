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
import { StoreDto, StoreListQueryDto, StorePageDto } from './dto/store.dto';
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
}
