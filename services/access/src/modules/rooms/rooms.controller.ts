import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiIdempotencyKey, UuidParam } from '../../common/decorators/api-idempotency.decorator';
import { RequirePermission } from '../../common/decorators/auth.decorators';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { ApiStandardErrors } from '../../common/errors/api-standard-errors.decorator';
import { PERM } from '../../common/permissions';
import { type Actor, CurrentActor } from '../../common/utils/actor';
import {
  BedResponseDto, CreateBedDto, CreateRoomDto, CreateRoomTypeDto, RoomPageDto, RoomQueryDto, RoomResponseDto,
  RoomTypeResponseDto, UpdateBedDto, UpdateRoomDto, UpdateRoomTypeDto,
} from './dto/rooms.dto';
import { RoomsService } from './rooms.service';

@ApiTags('Rooms and beds')
@ApiBearerAuth()
@Controller()
export class RoomsController {
  constructor(private readonly service: RoomsService) {}

  // ----- room types -----
  @Post('room-types')
  @RequirePermission(PERM.roomWrite)
  @ApiOperation({ summary: 'Create a room type', description: `Permission: ${PERM.roomWrite}.` })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: RoomTypeResponseDto })
  @ApiStandardErrors(400, 401, 403, 500)
  createType(@Body() dto: CreateRoomTypeDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string) {
    return this.service.createType(dto, actor, key);
  }

  @Get('room-types')
  @RequirePermission(PERM.roomRead)
  @ApiOperation({ summary: 'List room types', description: `Permission: ${PERM.roomRead}. There are only a few, so the answer is a plain list.` })
  @ApiOkResponse({ type: [RoomTypeResponseDto] })
  @ApiStandardErrors(401, 403, 500)
  listTypes() {
    return this.service.listTypes();
  }

  @Patch('room-types/:id')
  @HttpCode(200)
  @RequirePermission(PERM.roomWrite)
  @ApiOperation({ summary: 'Update a room type', description: `Permission: ${PERM.roomWrite}. Send \`version\`.` })
  @ApiOkResponse({ type: RoomTypeResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  updateType(@Param('id', UuidParam()) id: string, @Body() dto: UpdateRoomTypeDto, @CurrentActor() actor: Actor) {
    return this.service.updateType(id, dto, actor);
  }

  // ----- rooms -----
  @Post('rooms')
  @RequirePermission(PERM.roomWrite)
  @ApiOperation({ summary: 'Create a room', description: `Permission: ${PERM.roomWrite}. The code is unique (409 DUPLICATE).` })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: RoomResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 500)
  createRoom(@Body() dto: CreateRoomDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string) {
    return this.service.createRoom(dto, actor, key);
  }

  @Get('rooms')
  @RequirePermission(PERM.roomRead)
  @ApiOperation({ summary: 'Search rooms with their beds', description: `Permission: ${PERM.roomRead}.` })
  @ApiOkResponse({ type: RoomPageDto })
  @ApiStandardErrors(400, 401, 403, 500)
  searchRooms(@Query() query: RoomQueryDto) {
    return this.service.searchRooms(query);
  }

  @Get('rooms/:id')
  @RequirePermission(PERM.roomRead)
  @ApiOperation({ summary: 'Get one room with its beds', description: `Permission: ${PERM.roomRead}.` })
  @ApiOkResponse({ type: RoomResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 500)
  getRoom(@Param('id', UuidParam()) id: string) {
    return this.service.getRoom(id);
  }

  @Patch('rooms/:id')
  @HttpCode(200)
  @RequirePermission(PERM.roomWrite)
  @ApiOperation({ summary: 'Update a room', description: `Permission: ${PERM.roomWrite}. Send \`version\` and only the fields to change.` })
  @ApiOkResponse({ type: RoomResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  updateRoom(@Param('id', UuidParam()) id: string, @Body() dto: UpdateRoomDto, @CurrentActor() actor: Actor) {
    return this.service.updateRoom(id, dto, actor);
  }

  // ----- beds -----
  @Post('rooms/:roomId/beds')
  @RequirePermission(PERM.roomWrite)
  @ApiOperation({ summary: 'Add a bed to a room', description: `Permission: ${PERM.roomWrite}. A new bed starts VACANT. The code is unique inside the room.` })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: BedResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 500)
  createBed(@Param('roomId', UuidParam()) roomId: string, @Body() dto: CreateBedDto, @CurrentActor() actor: Actor, @IdempotencyKey() key?: string) {
    return this.service.createBed(roomId, dto, actor, key);
  }

  @Patch('beds/:id')
  @HttpCode(200)
  @RequirePermission(PERM.roomWrite)
  @ApiOperation({ summary: 'Change the code of a bed', description: `Permission: ${PERM.roomWrite}. The status changes through the bed board, not here.` })
  @ApiOkResponse({ type: BedResponseDto })
  @ApiStandardErrors(400, 401, 403, 404, 409, 422, 500)
  updateBed(@Param('id', UuidParam()) id: string, @Body() dto: UpdateBedDto, @CurrentActor() actor: Actor) {
    return this.service.updateBed(id, dto, actor);
  }
}
