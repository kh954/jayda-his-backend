import { Injectable } from '@nestjs/common';
import { PageDto, skipTake, toPage } from '../../common/dto/pagination.dto';
import {
  businessRule,
  conflict,
  notFound,
} from '../../common/errors/app.exception';
import {
  type Tx,
  writeAudit,
  writeOutbox,
} from '../../common/events/transaction-helpers';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { type Actor, auditActor } from '../../common/utils/actor';
import {
  contains,
  ensureUpdated,
  ensureVersion,
  iso,
  parseSort,
} from '../../common/utils/query';
import type { Prisma, Staff } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ADMIN_ROLE_CODE } from '../roles/roles.service';
import {
  CreateStaffDto,
  StaffQueryDto,
  StaffResponseDto,
  UpdateStaffDto,
} from './dto/staff.dto';

const SORTABLE = {
  fullNameAr: 'fullNameAr',
  fullNameEn: 'fullNameEn',
  staffType: 'staffType',
  createdAt: 'createdAt',
};

export function toStaffResponse(
  s: Staff & { userAccount?: { id: string } | null },
): StaffResponseDto {
  return {
    id: s.id,
    fullNameAr: s.fullNameAr,
    fullNameEn: s.fullNameEn,
    staffType: s.staffType,
    licenseNo: s.licenseNo,
    phone: s.phone,
    active: s.active,
    hasUserAccount: !!s.userAccount,
    createdAt: iso(s.createdAt),
    updatedAt: iso(s.updatedAt),
    version: s.rowVersion,
  };
}

function eventPayload(s: Staff) {
  return {
    staffId: s.id,
    staffType: s.staffType,
    fullNameAr: s.fullNameAr,
    fullNameEn: s.fullNameEn,
    active: s.active,
    occurredAt: new Date().toISOString(),
  };
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  create(
    dto: CreateStaffDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<StaffResponseDto> {
    return this.idempotency.execute(
      { key, userId: actor.userId, operation: 'POST /staff', request: dto },
      async (tx) => {
        if (dto.licenseNo) await this.assertLicenseFree(tx, dto.licenseNo);
        const staff = await tx.staff.create({
          data: {
            fullNameAr: dto.fullNameAr,
            fullNameEn: dto.fullNameEn ?? null,
            staffType: dto.staffType,
            licenseNo: dto.licenseNo ?? null,
            phone: dto.phone ?? null,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'STAFF_CREATED',
          resourceType: 'staff',
          resourceId: staff.id,
          outcome: 'SUCCESS',
          detail: { staffType: staff.staffType },
        });
        await writeOutbox(tx, {
          aggregateType: 'staff',
          aggregateId: staff.id,
          eventType: 'StaffCreated',
          payload: eventPayload(staff),
        });
        return toStaffResponse(staff);
      },
    );
  }

  async list(q: StaffQueryDto): Promise<PageDto<StaffResponseDto>> {
    const where: Prisma.StaffWhereInput = {
      staffType: q.staffType,
      active: q.active,
      ...(q.q
        ? {
            OR: [
              { fullNameAr: contains(q.q) },
              { fullNameEn: contains(q.q) },
              { licenseNo: contains(q.q) },
              { phone: contains(q.q) },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.staff.findMany({
        where,
        orderBy: parseSort(q.sort, SORTABLE, [{ fullNameAr: 'asc' }]),
        ...skipTake(q),
        include: { userAccount: { select: { id: true } } },
      }),
      this.prisma.staff.count({ where }),
    ]);
    return toPage(rows.map(toStaffResponse), total, q);
  }

  async get(id: string): Promise<StaffResponseDto> {
    const staff = await this.prisma.staff.findUnique({
      where: { id },
      include: { userAccount: { select: { id: true } } },
    });
    if (!staff) throw notFound('Staff', id);
    return toStaffResponse(staff);
  }

  async update(
    id: string,
    dto: UpdateStaffDto,
    actor: Actor,
  ): Promise<StaffResponseDto> {
    const { version, ...changes } = dto;
    const changed = Object.entries(changes).filter(([, v]) => v !== undefined);
    if (changed.length === 0)
      throw businessRule(
        'NOTHING_TO_UPDATE',
        'Send at least one field to change',
      );

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.staff.findUnique({ where: { id } });
      if (!current) throw notFound('Staff', id);
      ensureVersion(current, version);
      if (changes.licenseNo && changes.licenseNo !== current.licenseNo)
        await this.assertLicenseFree(tx, changes.licenseNo, id);

      const res = await tx.staff.updateMany({
        where: { id, rowVersion: version },
        data: { ...Object.fromEntries(changed), rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      const staff = await tx.staff.findUniqueOrThrow({
        where: { id },
        include: { userAccount: { select: { id: true } } },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'STAFF_UPDATED',
        resourceType: 'staff',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      await writeOutbox(tx, {
        aggregateType: 'staff',
        aggregateId: id,
        eventType: 'StaffUpdated',
        payload: eventPayload(staff),
      });
      return toStaffResponse(staff);
    });
  }

  /** Deactivates the staff member and ends all their sessions. History stays; nothing is deleted. */
  deactivate(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<StaffResponseDto> {
    return this.setActive(id, version, actor, false);
  }

  /** Reactivates the staff member. Their login account keeps its own status (an admin re-enables it if needed). */
  reactivate(
    id: string,
    version: number,
    actor: Actor,
  ): Promise<StaffResponseDto> {
    return this.setActive(id, version, actor, true);
  }

  private async setActive(
    id: string,
    version: number,
    actor: Actor,
    active: boolean,
  ): Promise<StaffResponseDto> {
    if (!active && actor.staffId === id) {
      throw businessRule(
        'SELF_ACTION_NOT_ALLOWED',
        'You cannot deactivate yourself',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.staff.findUnique({
        where: { id },
        include: { userAccount: { select: { id: true } } },
      });
      if (!current) throw notFound('Staff', id);
      ensureVersion(current, version);
      if (current.active === active) {
        throw businessRule(
          'INVALID_STATE',
          active
            ? 'The staff member is already active'
            : 'The staff member is already inactive',
        );
      }
      if (!active && current.userAccount)
        await this.assertNotLastAdmin(tx, current.userAccount.id);
      const res = await tx.staff.updateMany({
        where: { id, rowVersion: version },
        data: { active, rowVersion: { increment: 1 } },
      });
      ensureUpdated(res.count);
      if (!active && current.userAccount) {
        await tx.refreshToken.updateMany({
          where: { userId: current.userAccount.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      const staff = await tx.staff.findUniqueOrThrow({
        where: { id },
        include: { userAccount: { select: { id: true } } },
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active ? 'STAFF_REACTIVATED' : 'STAFF_DEACTIVATED',
        resourceType: 'staff',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      await writeOutbox(tx, {
        aggregateType: 'staff',
        aggregateId: id,
        eventType: active ? 'StaffReactivated' : 'StaffDeactivated',
        payload: eventPayload(staff),
      });
      return toStaffResponse(staff);
    });
  }

  /** Deactivating the person behind the last active PLATFORM_ADMIN account would lock everyone out. */
  private async assertNotLastAdmin(tx: Tx, userId: string): Promise<void> {
    const isAdmin = await tx.userRole.count({
      where: { userId, role: { code: ADMIN_ROLE_CODE } },
    });
    if (!isAdmin) return;
    const others = await tx.userAccount.count({
      where: {
        id: { not: userId },
        status: 'ACTIVE',
        staff: { active: true },
        userRoles: { some: { role: { code: ADMIN_ROLE_CODE } } },
      },
    });
    if (others === 0)
      throw businessRule(
        'LOCKOUT_PREVENTED',
        `This person holds the last active ${ADMIN_ROLE_CODE} account`,
      );
  }

  /** Two active staff members cannot share a licence number. */
  private async assertLicenseFree(
    tx: Tx,
    licenseNo: string,
    exceptId?: string,
  ): Promise<void> {
    const other = await tx.staff.findFirst({
      where: {
        licenseNo: { equals: licenseNo, mode: 'insensitive' },
        active: true,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (other)
      throw conflict(
        'DUPLICATE',
        'Another active staff member has this licence number',
        { field: 'licenseNo' },
      );
  }
}
