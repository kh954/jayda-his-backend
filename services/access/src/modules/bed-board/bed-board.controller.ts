import { Body, Controller, Get, HttpCode, Param, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UuidParam } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import { BedResponseDto } from '../rooms/dto/rooms.dto';
import { BedBoardService } from './bed-board.service';
import { BedBoardQueryDto, BedBoardResponseDto, BedHistoryItemDto, ChangeBedStatusDto } from './dto/bed-board.dto';

@ApiTags('Bed board')
@ApiBearerAuth()
@Controller()
export class BedBoardController {
  constructor(private readonly service: BedBoardService) {}

  @Get('bed-board')
  @RequirePermission(PERM.bedBoardRead)
  @ApiOperation({
    summary: 'The live map of rooms and beds',
    description: `Permission: ${PERM.bedBoardRead}. Every room with its beds, each bed's status and who is in it, plus bed counts by status. Filter by unit, status or room.`,
  })
  @ApiOkResponse({ type: BedBoardResponseDto })
  @ApiStandardErrors(400, 401, 403, 500)
  board(@Query() query: BedBoardQueryDto) {
    return this.service.board(query);
  }

  @Patch('beds/:id/status')
  @HttpCode(200)
  @RequirePermission(PERM.bedStatusWrite)
  @ApiOperation({
    summary: 'Change a bed status by hand (cleaning, ready, blocked)',
    description: `Permission: ${PERM.bedStatusWrite}. Allowed: VACANT to CLEANING or BLOCKED; AWAITING_EXIT to CLEANING; CLEANING to VACANT or BLOCKED; BLOCKED to VACANT or CLEANING. OCCUPIED is never set or left here: admit, transfer or depart the patient instead (422 BED_OCCUPIED).`,
  })
  @ApiOkResponse({ type: BedResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  changeStatus(@Param('id', UuidParam()) id: string, @Body() dto: ChangeBedStatusDto, @CurrentActor() actor: Actor) {
    return this.service.changeStatus(id, dto, actor);
  }

  @Get('beds/:id/history')
  @RequirePermission(PERM.bedBoardRead)
  @ApiOperation({ summary: 'Status history of a bed', description: `Permission: ${PERM.bedBoardRead}. Oldest first.` })
  @ApiOkResponse({ type: [BedHistoryItemDto] })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  history(@Param('id', UuidParam()) id: string) {
    return this.service.history(id);
  }
}
