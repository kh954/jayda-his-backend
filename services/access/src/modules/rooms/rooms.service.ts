import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import { businessRule, conflict, notFound } from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import { contains, ensureUpdated, ensureVersion, iso } from '../../common/utils/query';
import type { Bed, Prisma, Room, RoomType } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BedResponseDto, CreateBedDto, CreateRoomDto, CreateRoomTypeDto, RoomQueryDto, RoomResponseDto, RoomTypeResponseDto,
  UpdateBedDto, UpdateRoomDto, UpdateRoomTypeDto,
} from './dto/rooms.dto';

const toType = (t: RoomType): RoomTypeResponseDto => ({
  id: t.id, name: t.name, level: t.level, priceTierId: t.priceTierId, createdAt: iso(t.createdAt), updatedAt: iso(t.updatedAt), version: t.rowVersion,
});
export const toBed = (b: Bed): BedResponseDto => ({
  id: b.id, roomId: b.roomId, code: b.code, status: b.currentStatus, createdAt: iso(b.createdAt), updatedAt: iso(b.updatedAt), version: b.rowVersion,
});
type RoomRow = Room & { roomType: { name: string }; beds: Bed[] };
const toRoom = (r: RoomRow): RoomResponseDto => ({
  id: r.id, code: r.code, floor: r.floor, unit: r.unit, roomTypeId: r.roomTypeId, roomTypeName: r.roomType.name,
  beds: [...r.beds].sort((a, b) => a.code.localeCompare(b.code)).map(toBed),
  createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt), version: r.rowVersion,
});
const ROOM_INCLUDE = { roomType: { select: { name: true } }, beds: true } as const;

/** Changed fields of a PATCH body (everything but `version` that was actually sent). */
function changedOf<T extends { version: number }>(dto: T) {
  const { version, ...rest } = dto;
  const changed = Object.entries(rest).filter(([, v]) => v !== undefined);
  if (changed.length === 0) throw businessRule('NOTHING_TO_UPDATE', 'Send at least one field to change');
  return { version, changed };
}

@Injectable()
export class RoomsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ----- room types -----
  createType(dto: CreateRoomTypeDto, actor: Actor, key: string | undefined): Promise<RoomTypeResponseDto> {
    return this.idempotency.execute({ key, userId: actor.userId, operation: 'POST /room-types', request: dto }, async (tx) => {
      const row = await tx.roomType.create({ data: { name: dto.name, level: dto.level, priceTierId: dto.priceTierId } });
      await writeAudit(tx, { ...auditActor(actor), action: 'ROOM_TYPE_CREATED', resourceType: 'room_type', resourceId: row.id, outcome: 'SUCCESS' });
      return toType(row);
    });
  }

  async listTypes(): Promise<RoomTypeResponseDto[]> {
    return (await this.prisma.roomType.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }] })).map(toType);
  }

  updateType(id: string, dto: UpdateRoomTypeDto, actor: Actor): Promise<RoomTypeResponseDto> {
    const { version, changed } = changedOf(dto);
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.roomType.findUnique({ where: { id } });
      if (!cur) throw notFound('Room type', id);
      ensureVersion(cur, version);
      ensureUpdated((await tx.roomType.updateMany({ where: { id, rowVersion: version }, data: { ...Object.fromEntries(changed), rowVersion: { increment: 1 } } })).count);
      const row = await tx.roomType.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { ...auditActor(actor), action: 'ROOM_TYPE_UPDATED', resourceType: 'room_type', resourceId: id, outcome: 'SUCCESS', detail: { fields: changed.map(([k]) => k) } });
      return toType(row);
    });
  }

  // ----- rooms -----
  createRoom(dto: CreateRoomDto, actor: Actor, key: string | undefined): Promise<RoomResponseDto> {
    return this.idempotency.execute({ key, userId: actor.userId, operation: 'POST /rooms', request: dto }, async (tx) => {
      if (!(await tx.roomType.findUnique({ where: { id: dto.roomTypeId }, select: { id: true } }))) throw notFound('Room type', dto.roomTypeId);
      if (await tx.room.findUnique({ where: { code: dto.code }, select: { id: true } })) {
        throw conflict('DUPLICATE', 'A room with this code already exists', { field: 'code' });
      }
      const row = await tx.room.create({ data: { code: dto.code, floor: dto.floor, roomTypeId: dto.roomTypeId, unit: dto.unit }, include: ROOM_INCLUDE });
      await writeAudit(tx, { ...auditActor(actor), action: 'ROOM_CREATED', resourceType: 'room', resourceId: row.id, outcome: 'SUCCESS', detail: { code: dto.code } });
      return toRoom(row);
    });
  }

  async getRoom(id: string): Promise<RoomResponseDto> {
    const row = await this.prisma.room.findUnique({ where: { id }, include: ROOM_INCLUDE });
    if (!row) throw notFound('Room', id);
    return toRoom(row);
  }

  async searchRooms(q: RoomQueryDto): Promise<PageDto<RoomResponseDto>> {
    const where: Prisma.RoomWhereInput = {};
    if (q.q) where.code = contains(q.q);
    if (q.unit) where.unit = q.unit;
    if (q.roomTypeId) where.roomTypeId = q.roomTypeId;
    const [rows, total] = await Promise.all([
      this.prisma.room.findMany({ where, include: ROOM_INCLUDE, orderBy: [{ code: 'asc' }, { id: 'asc' }], ...skipTake(q) }),
      this.prisma.room.count({ where }),
    ]);
    return toPage(rows.map(toRoom), total, q);
  }

  updateRoom(id: string, dto: UpdateRoomDto, actor: Actor): Promise<RoomResponseDto> {
    const { version, changed } = changedOf(dto);
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.room.findUnique({ where: { id } });
      if (!cur) throw notFound('Room', id);
      ensureVersion(cur, version);
      if (dto.roomTypeId && !(await tx.roomType.findUnique({ where: { id: dto.roomTypeId }, select: { id: true } }))) throw notFound('Room type', dto.roomTypeId);
      if (dto.code && dto.code !== cur.code && (await tx.room.findUnique({ where: { code: dto.code }, select: { id: true } }))) {
        throw conflict('DUPLICATE', 'A room with this code already exists', { field: 'code' });
      }
      ensureUpdated((await tx.room.updateMany({ where: { id, rowVersion: version }, data: { ...Object.fromEntries(changed), rowVersion: { increment: 1 } } })).count);
      const row = await tx.room.findUniqueOrThrow({ where: { id }, include: ROOM_INCLUDE });
      await writeAudit(tx, { ...auditActor(actor), action: 'ROOM_UPDATED', resourceType: 'room', resourceId: id, outcome: 'SUCCESS', detail: { fields: changed.map(([k]) => k) } });
      return toRoom(row);
    });
  }

  // ----- beds -----
  createBed(roomId: string, dto: CreateBedDto, actor: Actor, key: string | undefined): Promise<BedResponseDto> {
    return this.idempotency.execute({ key, userId: actor.userId, operation: `POST /rooms/${roomId}/beds`, request: dto }, async (tx) => {
      if (!(await tx.room.findUnique({ where: { id: roomId }, select: { id: true } }))) throw notFound('Room', roomId);
      if (await tx.bed.findUnique({ where: { roomId_code: { roomId, code: dto.code } }, select: { id: true } })) {
        throw conflict('DUPLICATE', 'This room already has a bed with this code', { field: 'code' });
      }
      const row = await tx.bed.create({ data: { roomId, code: dto.code } });
      // First line of the bed's history: it starts VACANT.
      await tx.bedStatusEvent.create({ data: { bedId: row.id, status: 'VACANT', byUserId: actor.userId } });
      await writeAudit(tx, { ...auditActor(actor), action: 'BED_CREATED', resourceType: 'bed', resourceId: row.id, outcome: 'SUCCESS', detail: { roomId, code: dto.code } });
      return toBed(row);
    });
  }

  updateBed(id: string, dto: UpdateBedDto, actor: Actor): Promise<BedResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.bed.findUnique({ where: { id } });
      if (!cur) throw notFound('Bed', id);
      ensureVersion(cur, dto.version);
      if (dto.code === cur.code) throw businessRule('NOTHING_TO_UPDATE', 'The code is the same as the stored one');
      if (await tx.bed.findUnique({ where: { roomId_code: { roomId: cur.roomId, code: dto.code } }, select: { id: true } })) {
        throw conflict('DUPLICATE', 'This room already has a bed with this code', { field: 'code' });
      }
      ensureUpdated((await tx.bed.updateMany({ where: { id, rowVersion: dto.version }, data: { code: dto.code, rowVersion: { increment: 1 } } })).count);
      const row = await tx.bed.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { ...auditActor(actor), action: 'BED_UPDATED', resourceType: 'bed', resourceId: id, outcome: 'SUCCESS', detail: { fields: ['code'] } });
      return toBed(row);
    });
  }
}
