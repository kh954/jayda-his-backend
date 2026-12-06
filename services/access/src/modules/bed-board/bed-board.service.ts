import { Injectable } from '@nestjs/common';
import { notFound } from '../../common/errors/app.exception';
import { writeAudit } from '../../common/events/transaction-helpers';
import { type Actor, auditActor } from '../../common/utils/actor';
import { ensureVersion, iso } from '../../common/utils/query';
import type { BedStatus, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BedStatusService } from '../core/bed-status.service';
import type { BedResponseDto } from '../rooms/dto/rooms.dto';
import { toBed } from '../rooms/rooms.service';
import { BedBoardQueryDto, BedBoardResponseDto, BedHistoryItemDto, ChangeBedStatusDto } from './dto/bed-board.dto';

const STATUSES: BedStatus[] = ['VACANT', 'OCCUPIED', 'AWAITING_EXIT', 'CLEANING', 'BLOCKED'];

@Injectable()
export class BedBoardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly beds: BedStatusService,
  ) {}

  /**
   * The live map. One read, no writes. `occupant` comes from the bed's open assignment (the one with no end time),
   * so the board and the stay data can never show two different truths.
   */
  async board(q: BedBoardQueryDto): Promise<BedBoardResponseDto> {
    const bedWhere: Prisma.BedWhereInput = q.status ? { currentStatus: q.status } : {};
    const rooms = await this.prisma.room.findMany({
      where: { ...(q.unit ? { unit: q.unit } : {}), ...(q.roomId ? { id: q.roomId } : {}), ...(q.status ? { beds: { some: bedWhere } } : {}) },
      include: {
        roomType: { select: { name: true } },
        beds: {
          where: bedWhere,
          orderBy: { code: 'asc' },
          include: { assignments: { where: { toTs: null }, include: { stay: { include: { visit: { include: { patient: { select: { id: true, mrn: true, fullNameAr: true } } } } } } } } },
        },
      },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    const summary: Record<string, number> = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    summary.total = 0;
    const out = rooms.map((r) => ({
      id: r.id, code: r.code, floor: r.floor, unit: r.unit, roomTypeName: r.roomType.name,
      beds: r.beds.map((b) => {
        summary[b.currentStatus]++;
        summary.total++;
        const a = b.assignments[0];
        return {
          id: b.id, code: b.code, status: b.currentStatus, version: b.rowVersion,
          occupant: a
            ? { stayId: a.stayId, visitId: a.stay.visitId, patientId: a.stay.visit.patient.id, mrn: a.stay.visit.patient.mrn, fullNameAr: a.stay.visit.patient.fullNameAr, since: iso(a.fromTs) }
            : null,
        };
      }),
    }));
    return { generatedAt: new Date().toISOString(), summary, rooms: out };
  }

  /** A person on the ward marks a bed as being cleaned, ready, or blocked. Admissions and departures change OCCUPIED themselves. */
  changeStatus(id: string, dto: ChangeBedStatusDto, actor: Actor): Promise<BedResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.bed.findUnique({ where: { id } });
      if (!cur) throw notFound('Bed', id);
      ensureVersion(cur, dto.version);
      this.beds.assertManualTransition(cur.currentStatus, dto.status);
      await this.beds.set(tx, cur, dto.status, actor.userId);
      const row = await tx.bed.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { ...auditActor(actor), action: 'BED_STATUS_CHANGED', resourceType: 'bed', resourceId: id, outcome: 'SUCCESS', detail: { from: cur.currentStatus, to: dto.status } });
      return toBed(row);
    });
  }

  async history(id: string): Promise<BedHistoryItemDto[]> {
    const bed = await this.prisma.bed.findUnique({ where: { id }, select: { id: true } });
    if (!bed) throw notFound('Bed', id);
    const rows = await this.prisma.bedStatusEvent.findMany({ where: { bedId: id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    return rows.map((e) => ({ status: e.status, at: iso(e.at), byUserId: e.byUserId }));
  }
}
