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
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { HospitalClock } from '../core/hospital-clock.service';
import { SlotEngine } from '../core/slot-engine.service';
import {
  AssignClinicDto,
  CreateDoctorProfileDto,
  DoctorClinicResponseDto,
  DoctorProfileQueryDto,
  DoctorProfileResponseDto,
  UpdateDoctorClinicDto,
  UpdateDoctorProfileDto,
} from './dto/doctors.dto';

const DC_INCLUDE = { clinic: { select: { nameAr: true } } } as const;
const PROFILE_INCLUDE = {
  doctorClinics: { include: DC_INCLUDE, orderBy: { createdAt: 'asc' } },
} as const;
type DcRow = Prisma.DoctorClinicGetPayload<{ include: typeof DC_INCLUDE }>;
type ProfileRow = Prisma.DoctorProfileGetPayload<{
  include: typeof PROFILE_INCLUDE;
}>;

export function toDoctorClinic(d: DcRow): DoctorClinicResponseDto {
  return {
    id: d.id,
    doctorProfileId: d.doctorProfileId,
    clinicId: d.clinicId,
    clinicNameAr: d.clinic.nameAr,
    consultationMinutes: d.consultationMinutes,
    feeServiceId: d.feeServiceId,
    followupFeeServiceId: d.followupFeeServiceId,
    active: d.active,
    createdAt: iso(d.createdAt),
    version: d.rowVersion,
  };
}

function toProfile(p: ProfileRow): DoctorProfileResponseDto {
  return {
    id: p.id,
    staffId: p.staffId,
    displayNameAr: p.displayNameAr,
    displayNameEn: p.displayNameEn,
    title: p.title,
    active: p.active,
    deactivatedAt: iso(p.deactivatedAt),
    clinics: p.doctorClinics.map(toDoctorClinic),
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
    version: p.rowVersion,
  };
}

/** Step 2 of adding a doctor: the clinic profile (clinics served, consultation length, fee codes). */
@Injectable()
export class DoctorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly slots: SlotEngine,
    private readonly clock: HospitalClock,
  ) {}

  async create(
    dto: CreateDoctorProfileDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<DoctorProfileResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: 'POST /doctor-profiles',
        request: dto,
      },
      async (tx) => {
        const existing = await tx.doctorProfile.findUnique({
          where: { staffId: dto.staffId },
          select: { id: true },
        });
        if (existing)
          throw conflict(
            'DUPLICATE',
            'This staff member already has a doctor profile',
            { field: 'staffId', doctorProfileId: existing.id },
          );
        const p = await tx.doctorProfile.create({
          data: {
            staffId: dto.staffId,
            displayNameAr: dto.displayNameAr,
            displayNameEn: dto.displayNameEn ?? null,
            title: dto.title ?? null,
          },
          include: PROFILE_INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'DOCTOR_PROFILE_CREATED',
          resourceType: 'doctor_profile',
          resourceId: p.id,
          outcome: 'SUCCESS',
          detail: { staffId: dto.staffId },
        });
        await this.profileChanged(tx, p, 'CREATED');
        return toProfile(p);
      },
    );
  }

  async list(
    q: DoctorProfileQueryDto,
  ): Promise<PageDto<DoctorProfileResponseDto>> {
    const where: Prisma.DoctorProfileWhereInput = {
      active: q.active,
      staffId: q.staffId,
      ...(q.clinicId
        ? { doctorClinics: { some: { clinicId: q.clinicId, active: true } } }
        : {}),
      ...(q.q
        ? {
            OR: [
              { displayNameAr: contains(q.q) },
              { displayNameEn: contains(q.q) },
              { title: contains(q.q) },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.doctorProfile.findMany({
        where,
        include: PROFILE_INCLUDE,
        orderBy: parseSort(
          q.sort,
          { displayNameAr: 'displayNameAr', createdAt: 'createdAt' },
          [{ displayNameAr: 'asc' }],
        ),
        ...skipTake(q),
      }),
      this.prisma.doctorProfile.count({ where }),
    ]);
    return toPage(rows.map(toProfile), total, q);
  }

  async get(id: string): Promise<DoctorProfileResponseDto> {
    const p = await this.prisma.doctorProfile.findUnique({
      where: { id },
      include: PROFILE_INCLUDE,
    });
    if (!p) throw notFound('Doctor profile', id);
    return toProfile(p);
  }

  async update(
    id: string,
    dto: UpdateDoctorProfileDto,
    actor: Actor,
  ): Promise<DoctorProfileResponseDto> {
    const { version, ...rest } = dto;
    const changed = Object.entries(rest).filter(([, v]) => v !== undefined);
    if (changed.length === 0)
      throw businessRule(
        'NOTHING_TO_UPDATE',
        'Send at least one field to change',
      );
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.doctorProfile.findUnique({ where: { id } });
      if (!cur) throw notFound('Doctor profile', id);
      ensureVersion(cur, version);
      ensureUpdated(
        (
          await tx.doctorProfile.updateMany({
            where: { id, rowVersion: version },
            data: {
              ...Object.fromEntries(changed),
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      const p = await tx.doctorProfile.findUniqueOrThrow({
        where: { id },
        include: PROFILE_INCLUDE,
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'DOCTOR_PROFILE_UPDATED',
        resourceType: 'doctor_profile',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      await this.profileChanged(tx, p, 'UPDATED');
      return toProfile(p);
    });
  }

  /**
   * Removing a doctor = deactivating. Future booked appointments must be moved or cancelled first
   * (422 HAS_FUTURE_APPOINTMENTS lists them); then the doctor's future free slots are closed. History stays.
   */
  async setActive(
    id: string,
    version: number,
    active: boolean,
    actor: Actor,
  ): Promise<DoctorProfileResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.doctorProfile.findUnique({
        where: { id },
        include: { doctorClinics: { select: { id: true } } },
      });
      if (!cur) throw notFound('Doctor profile', id);
      ensureVersion(cur, version);
      if (cur.active === active)
        throw businessRule(
          'INVALID_STATE',
          `The doctor is already ${active ? 'active' : 'inactive'}`,
        );
      if (!active)
        await this.slots.assertNoFutureBookings(
          tx,
          { doctorProfileId: id },
          'The doctor',
        );
      ensureUpdated(
        (
          await tx.doctorProfile.updateMany({
            where: { id, rowVersion: version },
            data: {
              active,
              deactivatedAt: active ? null : this.clock.now(),
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      if (cur.doctorClinics.length) {
        const h = this.slots.horizon(26);
        await this.slots.reconcile(
          tx,
          h.from,
          h.to,
          cur.doctorClinics.map((d) => d.id),
        );
      }
      const p = await tx.doctorProfile.findUniqueOrThrow({
        where: { id },
        include: PROFILE_INCLUDE,
      });
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active ? 'DOCTOR_REACTIVATED' : 'DOCTOR_DEACTIVATED',
        resourceType: 'doctor_profile',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      await this.profileChanged(tx, p, active ? 'REACTIVATED' : 'DEACTIVATED');
      return toProfile(p);
    });
  }

  // ---------------- clinics served ----------------

  async assignClinic(
    doctorProfileId: string,
    dto: AssignClinicDto,
    actor: Actor,
    key: string | undefined,
  ): Promise<DoctorClinicResponseDto> {
    return this.idempotency.execute(
      {
        key,
        userId: actor.userId,
        operation: `POST /doctor-profiles/${doctorProfileId}/clinics`,
        request: dto,
      },
      async (tx) => {
        const doctor = await tx.doctorProfile.findUnique({
          where: { id: doctorProfileId },
        });
        if (!doctor) throw notFound('Doctor profile', doctorProfileId);
        if (!doctor.active)
          throw businessRule('DOCTOR_INACTIVE', 'The doctor is inactive');
        const clinic = await tx.clinic.findUnique({
          where: { id: dto.clinicId },
        });
        if (!clinic) throw notFound('Clinic', dto.clinicId);
        if (!clinic.active)
          throw businessRule('CLINIC_INACTIVE', 'The clinic is inactive');
        const existing = await tx.doctorClinic.findUnique({
          where: {
            doctorProfileId_clinicId: {
              doctorProfileId,
              clinicId: dto.clinicId,
            },
          },
        });
        if (existing) {
          throw conflict(
            'DUPLICATE',
            existing.active
              ? 'The doctor already serves this clinic'
              : 'The doctor served this clinic before: reactivate that assignment',
            {
              doctorClinicId: existing.id,
            },
          );
        }
        const dc = await tx.doctorClinic.create({
          data: {
            doctorProfileId,
            clinicId: dto.clinicId,
            consultationMinutes:
              dto.consultationMinutes ?? clinic.defaultSlotMinutes,
            feeServiceId: dto.feeServiceId ?? null,
            followupFeeServiceId: dto.followupFeeServiceId ?? null,
          },
          include: DC_INCLUDE,
        });
        await writeAudit(tx, {
          ...auditActor(actor),
          action: 'DOCTOR_CLINIC_ASSIGNED',
          resourceType: 'doctor_clinic',
          resourceId: dc.id,
          outcome: 'SUCCESS',
          detail: { doctorProfileId, clinicId: dto.clinicId },
        });
        await this.profileChanged(
          tx,
          await tx.doctorProfile.findUniqueOrThrow({
            where: { id: doctorProfileId },
            include: PROFILE_INCLUDE,
          }),
          'CLINIC_ASSIGNED',
        );
        return toDoctorClinic(dc);
      },
    );
  }

  async updateDoctorClinic(
    id: string,
    dto: UpdateDoctorClinicDto,
    actor: Actor,
  ): Promise<DoctorClinicResponseDto> {
    const { version, ...rest } = dto;
    const changed = Object.entries(rest).filter(([, v]) => v !== undefined);
    if (changed.length === 0)
      throw businessRule(
        'NOTHING_TO_UPDATE',
        'Send at least one field to change',
      );
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.doctorClinic.findUnique({ where: { id } });
      if (!cur) throw notFound('Doctor clinic', id);
      ensureVersion(cur, version);
      ensureUpdated(
        (
          await tx.doctorClinic.updateMany({
            where: { id, rowVersion: version },
            data: {
              ...Object.fromEntries(changed),
              rowVersion: { increment: 1 },
            },
          })
        ).count,
      );
      await writeAudit(tx, {
        ...auditActor(actor),
        action: 'DOCTOR_CLINIC_UPDATED',
        resourceType: 'doctor_clinic',
        resourceId: id,
        outcome: 'SUCCESS',
        detail: { fields: changed.map(([k]) => k) },
      });
      await this.profileChanged(
        tx,
        await tx.doctorProfile.findUniqueOrThrow({
          where: { id: cur.doctorProfileId },
          include: PROFILE_INCLUDE,
        }),
        'CLINIC_UPDATED',
      );
      return toDoctorClinic(
        await tx.doctorClinic.findUniqueOrThrow({
          where: { id },
          include: DC_INCLUDE,
        }),
      );
    });
  }

  async setDoctorClinicActive(
    id: string,
    version: number,
    active: boolean,
    actor: Actor,
  ): Promise<DoctorClinicResponseDto> {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.doctorClinic.findUnique({
        where: { id },
        include: { doctorProfile: true, clinic: true },
      });
      if (!cur) throw notFound('Doctor clinic', id);
      ensureVersion(cur, version);
      if (cur.active === active)
        throw businessRule(
          'INVALID_STATE',
          `The assignment is already ${active ? 'active' : 'inactive'}`,
        );
      if (active && !cur.doctorProfile.active)
        throw businessRule('DOCTOR_INACTIVE', 'The doctor is inactive');
      if (active && !cur.clinic.active)
        throw businessRule('CLINIC_INACTIVE', 'The clinic is inactive');
      if (!active)
        await this.slots.assertNoFutureBookings(
          tx,
          { slot: { doctorClinicId: id } },
          'This doctor at this clinic',
        );
      ensureUpdated(
        (
          await tx.doctorClinic.updateMany({
            where: { id, rowVersion: version },
            data: { active, rowVersion: { increment: 1 } },
          })
        ).count,
      );
      const h = this.slots.horizon(26);
      await this.slots.reconcile(tx, h.from, h.to, [id]);
      await writeAudit(tx, {
        ...auditActor(actor),
        action: active
          ? 'DOCTOR_CLINIC_REACTIVATED'
          : 'DOCTOR_CLINIC_DEACTIVATED',
        resourceType: 'doctor_clinic',
        resourceId: id,
        outcome: 'SUCCESS',
      });
      await this.profileChanged(
        tx,
        await tx.doctorProfile.findUniqueOrThrow({
          where: { id: cur.doctorProfileId },
          include: PROFILE_INCLUDE,
        }),
        active ? 'CLINIC_REACTIVATED' : 'CLINIC_REMOVED',
      );
      return toDoctorClinic(
        await tx.doctorClinic.findUniqueOrThrow({
          where: { id },
          include: DC_INCLUDE,
        }),
      );
    });
  }

  /** DoctorProfileChanged: billing (fee codes), clinical (doctor lists), analytics. */
  private async profileChanged(
    tx: Tx,
    p: ProfileRow,
    change: string,
  ): Promise<void> {
    await writeOutbox(tx, {
      aggregateType: 'doctor_profile',
      aggregateId: p.id,
      eventType: 'DoctorProfileChanged',
      payload: {
        doctorProfileId: p.id,
        staffId: p.staffId,
        change,
        displayNameAr: p.displayNameAr,
        active: p.active,
        clinics: p.doctorClinics.map((d) => ({
          doctorClinicId: d.id,
          clinicId: d.clinicId,
          active: d.active,
          consultationMinutes: d.consultationMinutes,
          feeServiceId: d.feeServiceId,
          followupFeeServiceId: d.followupFeeServiceId,
        })),
        occurredAt: new Date().toISOString(),
      },
    });
  }
}
