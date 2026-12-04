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
import type { AppointmentType, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SlotEngine } from '../core/slot-engine.service';
import {
  AppointmentTypeQueryDto,
  AppointmentTypeResponseDto,
  ClinicQueryDto,
  ClinicResponseDto,
  CreateAppointmentTypeDto,
  CreateClinicDto,
  CreateSpecialtyDto,
  SpecialtyQueryDto,
  SpecialtyResponseDto,
  UpdateAppointmentTypeDto,
  UpdateClinicDto,
  UpdateSpecialtyDto,
} from './dto/setup.dto';

const SPECIALTY_INCLUDE = {
  _count: { select: { clinics: { where: { active: true } } } },
} as const;
const CLINIC_INCLUDE = {
  specialty: { select: { code: true, nameAr: true } },
  _count: {
    select: {
      doctorClinics: {
        where: { active: true, doctorProfile: { active: true } },
      },
    },
  },
} as const;
type SpecialtyRow = Prisma.SpecialtyGetPayload<{
  include: typeof SPECIALTY_INCLUDE;
}>;
type ClinicRow = Prisma.ClinicGetPayload<{ include: typeof CLINIC_INCLUDE }>;

function toSpecialty(s: SpecialtyRow): SpecialtyResponseDto {
  return {
    id: s.id,
    code: s.code,
    nameAr: s.nameAr,
    nameEn: s.nameEn,
    active: s.active,
    activeClinics: s._count.clinics,
    createdAt: iso(s.createdAt),
    updatedAt: iso(s.updatedAt),
    version: s.rowVersion,
  };
}

export function toClinic(c: ClinicRow): ClinicResponseDto {
  return {
    id: c.id,
    specialtyId: c.specialtyId,
    specialtyCode: c.specialty.code,
    specialtyNameAr: c.specialty.nameAr,
    nameAr: c.nameAr,
    nameEn: c.nameEn,
    location: c.location,
    defaultSlotMinutes: c.defaultSlotMinutes,
    active: c.active,
    activeDoctors: c._count.doctorClinics,
    createdAt: iso(c.createdAt),
    updatedAt: iso(c.updatedAt),
    version: c.rowVersion,
  };
}

function toType(t: AppointmentType): AppointmentTypeResponseDto {
  return {
    id: t.id,
    code: t.code,
    nameAr: t.nameAr,
    nameEn: t.nameEn,
    durationMinutes: t.durationMinutes,
    feeServiceId: t.feeServiceId,
    active: t.active,
    createdAt: iso(t.createdAt),
    updatedAt: iso(t.updatedAt),
    version: t.rowVersion,
  };
}

function changedFields<T extends object>(dto: T): [string, unknown][] {
  const { version: _v, ...rest } = dto as T & { version?: number };
  const changed = Object.entries(rest).filter(([, v]) => v !== undefined);
  if (changed.length === 0)
    throw businessRule(
      'NOTHING_TO_UPDATE',
      'Send at least one field to change',
    );
  return changed;
}

/** Specialties, clinics and appointment types: the configuration the admin manages without a software release. */
@Injectable()
export class ClinicSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly slots: SlotEngine,
  ) {}

  // ---------------- specialties ----------------

  async createSpecialty(
    dto: CreateSpecialtyDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<SpecialtyResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /specialties',
        request: dto,
      },
      async (tx) => {
        if (await tx.specialty.findUnique({ where: { code: dto.code } }))
          throw conflict('DUPLICATE', `Specialty ${dto.code} already exists`, {
            field: 'code',
          });
        const s = await tx.specialty.create({
          data: {
            code: dto.code,
            nameAr: dto.nameAr,
            nameEn: dto.nameEn ?? null,
          },
          include: SPECIALTY_INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'SPECIALTY_CREATED',
          resourceType: 'specialty',
          resourceId: s.id,
          outcome: 'SUCCESS',
          detail: { code: s.code },
        });
        return toSpecialty(s);
      },
    );
  }

  async listSpecialties(
    q: SpecialtyQueryDto,
  ): Promise<PageDto<SpecialtyResponseDto>> {
    const where: Prisma.SpecialtyWhereInput = {
      active: q.active,
      ...(q.q
        ? {
            OR: [
              { code: contains(q.q) },
              { nameAr: contains(q.q) },
              { nameEn: contains(q.q) },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.specialty.findMany({
        where,
        include: SPECIALTY_INCLUDE,
        orderBy: parseSort(
          q.sort,
          { code: 'code', nameAr: 'nameAr', createdAt: 'createdAt' },
          [{ nameAr: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.specialty.count({ where }),
    ]);
    return toPage(rows.map(toSpecialty), total, q);
  }

  async getSpecialty(id: string): Promise<SpecialtyResponseDto> {
    const s = await this.prisma.specialty.findUnique({
      where: { id },
      include: SPECIALTY_INCLUDE,
    });
    if (!s) throw notFound('Specialty', id);
    return toSpecialty(s);
  }

  async updateSpecialty(
    id: string,
    dto: UpdateSpecialtyDto,
    actor: Actor,
  ): Promise<SpecialtyResponseDto> {
    const changed = changedFields(dto);
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.specialty.findUnique({ where: { id } });
      if (!cur) throw notFound('Specialty', id);
      ensureVersion(cur, dto.version);
      ensureUpdated(
        (
          await tx.specialty.updateMany({
            where: { id, rowVersion: dto.version },
            data: {
              ...Object.fromEntries(changed),
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'SPECIALTY_UPDATED',
        resourceType: 'specialty',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      return toSpecialty(
        await tx.specialty.findUniqueOrThrow({
          where: { id },
          include: SPECIALTY_INCLUDE,
        }),
      );
    });
  }

  /** A specialty with active clinics cannot be deactivated (retire the clinics first). */
  async setSpecialtyActive(
    id: string,
    version: number,
    active: boolean,
    actor: Actor,
  ): Promise<SpecialtyResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.specialty.findUnique({
        where: { id },
        include: SPECIALTY_INCLUDE,
      });
      if (!cur) throw notFound('Specialty', id);
      ensureVersion(cur, version);
      if (cur.active === active)
        throw businessRule(
          'INVALID_STATE',
          `The specialty is already ${active ? 'active' : 'inactive'}`,
        );
      if (!active && cur._count.clinics > 0) {
        throw businessRule(
          'HAS_ACTIVE_CLINICS',
          `The specialty still has ${cur._count.clinics} active clinic(s). Deactivate them first`,
          { activeClinics: cur._count.clinics },
        );
      }
      ensureUpdated(
        (
          await tx.specialty.updateMany({
            where: { id, rowVersion: version },
            data: { active, rowVersion: { increment: 1 } },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active ? 'SPECIALTY_REACTIVATED' : 'SPECIALTY_DEACTIVATED',
        resourceType: 'specialty',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toSpecialty(
        await tx.specialty.findUniqueOrThrow({
          where: { id },
          include: SPECIALTY_INCLUDE,
        }),
      );
    });
  }

  // ---------------- clinics ----------------

  async createClinic(
    dto: CreateClinicDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<ClinicResponseDto> {
    return this.idempotency.execute(
      { key, userId: actor.userId, operation: 'POST /clinics', request: dto },
      async (tx) => {
        await this.assertActiveSpecialty(tx, dto.specialtyId);
        await this.assertClinicNameFree(tx, dto.nameAr);
        const c = await tx.clinic.create({
          data: {
            specialtyId: dto.specialtyId,
            nameAr: dto.nameAr,
            nameEn: dto.nameEn ?? null,
            location: dto.location ?? null,
            defaultSlotMinutes: dto.defaultSlotMinutes,
          },
          include: CLINIC_INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'CLINIC_CREATED',
          resourceType: 'clinic',
          resourceId: c.id,
          outcome: 'SUCCESS',
        });
        await this.clinicChanged(tx, c, 'CREATED');
        return toClinic(c);
      },
    );
  }

  async listClinics(q: ClinicQueryDto): Promise<PageDto<ClinicResponseDto>> {
    const where: Prisma.ClinicWhereInput = {
      active: q.active,
      specialtyId: q.specialtyId,
      ...(q.q
        ? {
            OR: [
              { nameAr: contains(q.q) },
              { nameEn: contains(q.q) },
              { location: contains(q.q) },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.clinic.findMany({
        where,
        include: CLINIC_INCLUDE,
        orderBy: parseSort(
          q.sort,
          { nameAr: 'nameAr', createdAt: 'createdAt' },
          [{ nameAr: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.clinic.count({ where }),
    ]);
    return toPage(rows.map(toClinic), total, q);
  }

  async getClinic(id: string): Promise<ClinicResponseDto> {
    const c = await this.prisma.clinic.findUnique({
      where: { id },
      include: CLINIC_INCLUDE,
    });
    if (!c) throw notFound('Clinic', id);
    return toClinic(c);
  }

  async updateClinic(
    id: string,
    dto: UpdateClinicDto,
    actor: Actor,
  ): Promise<ClinicResponseDto> {
    const changed = changedFields(dto);
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.clinic.findUnique({ where: { id } });
      if (!cur) throw notFound('Clinic', id);
      ensureVersion(cur, dto.version);
      if (dto.specialtyId && dto.specialtyId !== cur.specialtyId)
        await this.assertActiveSpecialty(tx, dto.specialtyId);
      if (dto.nameAr && dto.nameAr !== cur.nameAr)
        await this.assertClinicNameFree(tx, dto.nameAr, id);
      ensureUpdated(
        (
          await tx.clinic.updateMany({
            where: { id, rowVersion: dto.version },
            data: {
              ...Object.fromEntries(changed),
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      const c = await tx.clinic.findUniqueOrThrow({
        where: { id },
        include: CLINIC_INCLUDE,
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'CLINIC_UPDATED',
        resourceType: 'clinic',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      await this.clinicChanged(tx, c, 'UPDATED');
      return toClinic(c);
    });
  }

  /**
   * Deactivating needs no future booked appointments (they are listed so reception can move them);
   * the clinic's future free slots are then closed. Reactivating needs an active specialty; run slot generation after.
   */
  async setClinicActive(
    id: string,
    version: number,
    active: boolean,
    actor: Actor,
  ): Promise<ClinicResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.clinic.findUnique({ where: { id } });
      if (!cur) throw notFound('Clinic', id);
      ensureVersion(cur, version);
      if (cur.active === active)
        throw businessRule(
          'INVALID_STATE',
          `The clinic is already ${active ? 'active' : 'inactive'}`,
        );
      if (active) await this.assertActiveSpecialty(tx, cur.specialtyId);
      else
        await this.slots.assertNoFutureBookings(
          tx,
          { clinicId: id },
          'The clinic',
        );
      ensureUpdated(
        (
          await tx.clinic.updateMany({
            where: { id, rowVersion: version },
            data: { active, rowVersion: { increment: 1 } },
          })
        ).count,
      );
      const dcIds = (
        await tx.doctorClinic.findMany({
          where: { clinicId: id },
          select: { id: true },
        })
      ).map((d) => d.id);
      if (dcIds.length) {
        const h = this.slots.horizon(26);
        await this.slots.reconcile(tx, h.from, h.to, dcIds);
      }
      const c = await tx.clinic.findUniqueOrThrow({
        where: { id },
        include: CLINIC_INCLUDE,
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active ? 'CLINIC_REACTIVATED' : 'CLINIC_DEACTIVATED',
        resourceType: 'clinic',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      await this.clinicChanged(tx, c, active ? 'REACTIVATED' : 'DEACTIVATED');
      return toClinic(c);
    });
  }

  // ---------------- appointment types ----------------

  async createType(
    dto: CreateAppointmentTypeDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<AppointmentTypeResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /appointment-types',
        request: dto,
      },
      async (tx) => {
        if (await tx.appointmentType.findUnique({ where: { code: dto.code } }))
          throw conflict(
            'DUPLICATE',
            `Appointment type ${dto.code} already exists`,
            { field: 'code' },
          );
        const t = await tx.appointmentType.create({
          data: {
            code: dto.code,
            nameAr: dto.nameAr,
            nameEn: dto.nameEn ?? null,
            durationMinutes: dto.durationMinutes,
            feeServiceId: dto.feeServiceId ?? null,
          },
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'APPOINTMENT_TYPE_CREATED',
          resourceType: 'appointment_type',
          resourceId: t.id,
          outcome: 'SUCCESS',
          detail: { code: t.code },
        });
        return toType(t);
      },
    );
  }

  async listTypes(
    q: AppointmentTypeQueryDto,
  ): Promise<PageDto<AppointmentTypeResponseDto>> {
    const where: Prisma.AppointmentTypeWhereInput = {
      active: q.active,
      ...(q.q
        ? {
            OR: [
              { code: contains(q.q) },
              { nameAr: contains(q.q) },
              { nameEn: contains(q.q) },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.appointmentType.findMany({
        where,
        orderBy: parseSort(q.sort, { code: 'code', nameAr: 'nameAr' }, [
          { code: 'asc' },
        ]),
        ...skipTake(q),
      }),
      this.prisma.appointmentType.count({ where }),
    ]);
    return toPage(rows.map(toType), total, q);
  }

  async getType(id: string): Promise<AppointmentTypeResponseDto> {
    const t = await this.prisma.appointmentType.findUnique({ where: { id } });
    if (!t) throw notFound('Appointment type', id);
    return toType(t);
  }

  async updateType(
    id: string,
    dto: UpdateAppointmentTypeDto,
    actor: Actor,
  ): Promise<AppointmentTypeResponseDto> {
    const changed = changedFields(dto);
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.appointmentType.findUnique({ where: { id } });
      if (!cur) throw notFound('Appointment type', id);
      ensureVersion(cur, dto.version);
      ensureUpdated(
        (
          await tx.appointmentType.updateMany({
            where: { id, rowVersion: dto.version },
            data: {
              ...Object.fromEntries(changed),
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'APPOINTMENT_TYPE_UPDATED',
        resourceType: 'appointment_type',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      return toType(
        await tx.appointmentType.findUniqueOrThrow({ where: { id } }),
      );
    });
  }

  /** Existing appointments keep their type; an inactive type just cannot be chosen for new bookings. */
  async setTypeActive(
    id: string,
    version: number,
    active: boolean,
    actor: Actor,
  ): Promise<AppointmentTypeResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.appointmentType.findUnique({ where: { id } });
      if (!cur) throw notFound('Appointment type', id);
      ensureVersion(cur, version);
      if (cur.active === active)
        throw businessRule(
          'INVALID_STATE',
          `The appointment type is already ${active ? 'active' : 'inactive'}`,
        );
      ensureUpdated(
        (
          await tx.appointmentType.updateMany({
            where: { id, rowVersion: version },
            data: { active, rowVersion: { increment: 1 } },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active
          ? 'APPOINTMENT_TYPE_REACTIVATED'
          : 'APPOINTMENT_TYPE_DEACTIVATED',
        resourceType: 'appointment_type',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      return toType(
        await tx.appointmentType.findUniqueOrThrow({ where: { id } }),
      );
    });
  }

  // ---------------- helpers ----------------

  private async assertActiveSpecialty(
    tx: Tx,
    specialtyId: string,
  ): Promise<void> {
    const s = await tx.specialty.findUnique({
      where: { id: specialtyId },
      select: { active: true },
    });
    if (!s) throw notFound('Specialty', specialtyId);
    if (!s.active)
      throw businessRule('SPECIALTY_INACTIVE', 'The specialty is inactive');
  }

  /** Two active clinics cannot share an Arabic name (reception picks clinics by name). */
  private async assertClinicNameFree(
    tx: Tx,
    nameAr: string,
    exceptId?: string,
  ): Promise<void> {
    const other = await tx.clinic.findFirst({
      where: {
        nameAr,
        active: true,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (other)
      throw conflict(
        'DUPLICATE',
        'An active clinic already has this Arabic name',
        { field: 'nameAr' },
      );
  }

  private async clinicChanged(
    tx: Tx,
    c: ClinicRow,
    change: string,
  ): Promise<void> {
    await writeOutbox(tx, {
      aggregateType: 'clinic',
      aggregateId: c.id,
      eventType: 'ClinicChanged',
      payload: {
        clinicId: c.id,
        change,
        specialtyId: c.specialtyId,
        specialtyCode: c.specialty.code,
        nameAr: c.nameAr,
        nameEn: c.nameEn,
        active: c.active,
        occurredAt: new Date().toISOString(),
      },
    });
  }
}
