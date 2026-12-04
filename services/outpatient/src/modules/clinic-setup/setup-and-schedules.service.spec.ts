import { PERM } from '../../common/permissions';
import { dateToDb, timeToDb } from '../../common/utils/clock';
import {
  ADMIN_ACTOR,
  configMock,
  createPrismaMock,
  expectAppError,
  fixedClock,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { SCHEDULE_BLOCK, SlotEngine } from '../core/slot-engine.service';
import { DoctorsService } from '../doctors/doctors.service';
import { SchedulesService } from '../schedules/schedules.service';
import { SlotsService } from '../schedules/slots.service';
import { ClinicSetupService } from './clinic-setup.service';

describe('Clinic setup, doctors, schedules and slots (business rules)', () => {
  let prisma: PrismaMock;
  let engine: SlotEngine;

  beforeEach(() => {
    prisma = createPrismaMock();
    const clock = fixedClock();
    engine = new SlotEngine(clock);
    jest.spyOn(engine, 'reconcile').mockResolvedValue({
      created: 0,
      reopened: 0,
      blocked: 0,
      conflicts: [],
    });
    jest.spyOn(engine, 'recount').mockResolvedValue();
  });

  describe('ClinicSetupService', () => {
    let service: ClinicSetupService;
    beforeEach(() => {
      service = new ClinicSetupService(prisma, idempotencyMock(prisma), engine);
    });

    it('409 DUPLICATE for an existing specialty code', async () => {
      prisma.specialty.findUnique.mockResolvedValue({ id: 's1' });
      await expectAppError(
        service.createSpecialty(
          { code: 'ANDROLOGY', nameAr: 'ذكورة' },
          ADMIN_ACTOR,
          KEY,
        ),
        'CONFLICT',
        'DUPLICATE',
      );
    });

    it('a specialty with active clinics cannot be deactivated', async () => {
      prisma.specialty.findUnique.mockResolvedValue({
        id: 's1',
        active: true,
        rowVersion: 1,
        _count: { clinics: 2 },
      });
      await expectAppError(
        service.setSpecialtyActive('s1', 1, false, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'HAS_ACTIVE_CLINICS',
      );
    });

    it('a clinic needs an active specialty and a free Arabic name', async () => {
      const dto = {
        specialtyId: 's1',
        nameAr: 'عيادة',
        defaultSlotMinutes: 15,
      };
      prisma.specialty.findUnique.mockResolvedValue({
        id: 's1',
        active: false,
      });
      await expectAppError(
        service.createClinic(dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'SPECIALTY_INACTIVE',
      );
      prisma.specialty.findUnique.mockResolvedValue({ id: 's1', active: true });
      prisma.clinic.findFirst.mockResolvedValue({ id: 'other' });
      await expectAppError(
        service.createClinic(dto, ADMIN_ACTOR, KEY),
        'CONFLICT',
        'DUPLICATE',
      );
    });

    it('a clinic with future bookings cannot be deactivated; same state is INVALID_STATE', async () => {
      prisma.clinic.findUnique.mockResolvedValue({
        id: 'c1',
        active: true,
        rowVersion: 1,
        specialtyId: 's1',
      });
      prisma.appointment.findMany.mockResolvedValue([
        { id: 'a1', startsAt: new Date('2026-12-07T07:00:00Z') },
      ]);
      prisma.appointment.count.mockResolvedValue(1);
      await expectAppError(
        service.setClinicActive('c1', 1, false, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'HAS_FUTURE_APPOINTMENTS',
      );
      await expectAppError(
        service.setClinicActive('c1', 1, true, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });

    it('update with no fields is NOTHING_TO_UPDATE', async () => {
      await expectAppError(
        service.updateClinic('c1', { version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'NOTHING_TO_UPDATE',
      );
    });
  });

  describe('DoctorsService', () => {
    let service: DoctorsService;
    beforeEach(() => {
      service = new DoctorsService(
        prisma,
        idempotencyMock(prisma),
        engine,
        fixedClock(),
      );
    });

    it('one profile per staff member', async () => {
      prisma.doctorProfile.findUnique.mockResolvedValue({ id: 'd0' });
      await expectAppError(
        service.create(
          {
            staffId: '2050c0f5-8222-4471-abd5-55d1db35f01b',
            displayNameAr: 'د. س',
          },
          ADMIN_ACTOR,
          KEY,
        ),
        'CONFLICT',
        'DUPLICATE',
      );
    });

    it('assigning a clinic needs an active doctor and clinic and refuses a duplicate', async () => {
      const dto = { clinicId: 'c1' };
      prisma.doctorProfile.findUnique.mockResolvedValue({
        id: 'd1',
        active: false,
      });
      await expectAppError(
        service.assignClinic('d1', dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'DOCTOR_INACTIVE',
      );
      prisma.doctorProfile.findUnique.mockResolvedValue({
        id: 'd1',
        active: true,
      });
      prisma.clinic.findUnique.mockResolvedValue({ id: 'c1', active: false });
      await expectAppError(
        service.assignClinic('d1', dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'CLINIC_INACTIVE',
      );
      prisma.clinic.findUnique.mockResolvedValue({
        id: 'c1',
        active: true,
        defaultSlotMinutes: 15,
      });
      prisma.doctorClinic.findUnique.mockResolvedValue({
        id: 'dc1',
        active: true,
      });
      await expectAppError(
        service.assignClinic('d1', dto, ADMIN_ACTOR, KEY),
        'CONFLICT',
        'DUPLICATE',
      );
    });

    it('a doctor with future bookings cannot be deactivated', async () => {
      prisma.doctorProfile.findUnique.mockResolvedValue({
        id: 'd1',
        active: true,
        rowVersion: 1,
        doctorClinics: [],
      });
      prisma.appointment.findMany.mockResolvedValue([
        { id: 'a1', startsAt: new Date('2026-12-07T07:00:00Z') },
      ]);
      prisma.appointment.count.mockResolvedValue(3);
      await expectAppError(
        service.setActive('d1', 1, false, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'HAS_FUTURE_APPOINTMENTS',
      );
    });
  });

  describe('SchedulesService', () => {
    let service: SchedulesService;
    const dc = {
      id: 'dc1',
      doctorProfileId: 'd1',
      active: true,
      consultationMinutes: 15,
      doctorProfile: { active: true },
      clinic: { active: true },
    };
    const dto = {
      weekday: 1,
      startTime: '09:00',
      endTime: '13:00',
      validFrom: '2026-12-05',
    };

    beforeEach(() => {
      service = new SchedulesService(
        prisma,
        idempotencyMock(prisma),
        engine,
        fixedClock(),
        configMock(),
      );
      prisma.doctorClinic.findUnique.mockResolvedValue(dc);
      prisma.scheduleTemplate.findMany.mockResolvedValue([]);
    });

    it('validates times and dates before touching the database', async () => {
      await expectAppError(
        service.createTemplate(
          'dc1',
          { ...dto, endTime: '08:00' },
          ADMIN_ACTOR,
          KEY,
        ),
        'VALIDATION_FAILED',
      );
      await expectAppError(
        service.createTemplate(
          'dc1',
          { ...dto, validTo: '2026-12-01' },
          ADMIN_ACTOR,
          KEY,
        ),
        'VALIDATION_FAILED',
      );
      await expectAppError(
        service.createTemplate(
          'dc1',
          { ...dto, validFrom: '2026-02-30' },
          ADMIN_ACTOR,
          KEY,
        ),
        'VALIDATION_FAILED',
      );
    });

    it('422 SESSION_TOO_SHORT and 422 INVALID_STATE for an inactive assignment', async () => {
      await expectAppError(
        service.createTemplate(
          'dc1',
          { ...dto, endTime: '09:10' },
          ADMIN_ACTOR,
          KEY,
        ),
        'BUSINESS_RULE',
        'SESSION_TOO_SHORT',
      );
      prisma.doctorClinic.findUnique.mockResolvedValue({
        ...dc,
        active: false,
      });
      await expectAppError(
        service.createTemplate('dc1', dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });

    it('409 SCHEDULE_OVERLAP when the doctor already has a session at that time (any clinic)', async () => {
      prisma.scheduleTemplate.findMany.mockResolvedValue([
        {
          id: 't0',
          startTime: timeToDb('12:00'),
          endTime: timeToDb('15:00'),
          validFrom: dateToDb('2026-12-01'),
          validTo: null,
        },
      ]);
      await expectAppError(
        service.createTemplate('dc1', dto, ADMIN_ACTOR, KEY),
        'CONFLICT',
        'SCHEDULE_OVERLAP',
      );
    });

    it('back-to-back sessions do not overlap', async () => {
      prisma.scheduleTemplate.findMany.mockResolvedValue([
        {
          id: 't0',
          startTime: timeToDb('13:00'),
          endTime: timeToDb('15:00'),
          validFrom: dateToDb('2026-12-01'),
          validTo: null,
        },
      ]);
      prisma.scheduleTemplate.create.mockResolvedValue({
        id: 't1',
        doctorClinicId: 'dc1',
        weekday: 1,
        startTime: timeToDb('09:00'),
        endTime: timeToDb('13:00'),
        slotMinutes: 15,
        maxOverbook: 0,
        validFrom: dateToDb('2026-12-05'),
        validTo: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        rowVersion: 1,
        doctorClinic: {
          clinicId: 'c1',
          doctorProfileId: 'd1',
          clinic: { nameAr: 'x' },
          doctorProfile: { displayNameAr: 'y' },
        },
      });
      await expect(
        service.createTemplate('dc1', dto, ADMIN_ACTOR, KEY),
      ).resolves.toBeDefined();
      expect(engine.reconcile).toHaveBeenCalled();
    });

    it('exceptions: past dates, LEAVE without a doctor, EXTRA_SESSION without times, whole-day kinds with times', async () => {
      const base = {
        dateFrom: '2026-12-10',
        dateTo: '2026-12-12',
        reason: 'x',
      };
      await expectAppError(
        service.createException(
          {
            ...base,
            kind: 'HOLIDAY',
            dateFrom: '2026-11-01',
            dateTo: '2026-11-02',
          },
          ADMIN_ACTOR,
          KEY,
        ),
        'BUSINESS_RULE',
        'DATE_IN_PAST',
      );
      await expectAppError(
        service.createException({ ...base, kind: 'LEAVE' }, ADMIN_ACTOR, KEY),
        'VALIDATION_FAILED',
      );
      await expectAppError(
        service.createException(
          { ...base, kind: 'EXTRA_SESSION', doctorProfileId: 'd1' },
          ADMIN_ACTOR,
          KEY,
        ),
        'VALIDATION_FAILED',
      );
      await expectAppError(
        service.createException(
          { ...base, kind: 'CLOSURE', startTime: '09:00', endTime: '10:00' },
          ADMIN_ACTOR,
          KEY,
        ),
        'VALIDATION_FAILED',
      );
    });

    it('updating a template needs a field', async () => {
      await expectAppError(
        service.updateTemplate('t1', { version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'NOTHING_TO_UPDATE',
      );
    });
  });

  describe('SlotsService', () => {
    let service: SlotsService;
    const view = (over: Record<string, unknown> = {}) => ({
      id: 's1',
      doctorClinicId: 'dc1',
      scheduleTemplateId: 't1',
      startsAt: new Date('2026-12-07T07:00:00Z'),
      endsAt: new Date('2026-12-07T07:15:00Z'),
      capacity: 1,
      status: 'OPEN',
      heldBy: null,
      heldUntil: null,
      blockReason: null,
      rowVersion: 1,
      doctorClinic: {
        active: true,
        clinicId: 'c1',
        doctorProfileId: 'd1',
        doctorProfile: { id: 'd1', displayNameAr: 'y', active: true },
        clinic: { id: 'c1', nameAr: 'x', active: true },
      },
      _count: { appointments: 0 },
      ...over,
    });

    beforeEach(() => {
      service = new SlotsService(prisma, engine, fixedClock(), configMock());
      prisma.slot.findUnique.mockResolvedValue(view());
      prisma.slot.findUniqueOrThrow.mockResolvedValue(view());
      prisma.slot.updateMany.mockResolvedValue({ count: 1 });
    });

    it('holds a free slot for SLOT_HOLD_MINUTES, 409 SLOT_HELD for another holder, 422 for a past or booked slot', async () => {
      await service.hold('s1', {}, ADMIN_ACTOR);
      const data = (
        prisma.slot.update.mock.calls[0][0] as { data: { heldUntil: Date } }
      ).data;
      expect(data.heldUntil.toISOString()).toBe('2026-12-04T08:10:00.000Z');
      prisma.slot.findUnique.mockResolvedValue(
        view({
          status: 'HELD',
          heldBy: 'other',
          heldUntil: new Date('2026-12-04T08:05:00Z'),
        }),
      );
      await expectAppError(
        service.hold('s1', {}, ADMIN_ACTOR),
        'CONFLICT',
        'SLOT_HELD',
      );
      prisma.slot.findUnique.mockResolvedValue(
        view({ startsAt: new Date('2026-12-04T07:00:00Z') }),
      );
      await expectAppError(
        service.hold('s1', {}, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'SLOT_UNAVAILABLE',
      );
      prisma.slot.findUnique.mockResolvedValue(
        view({ _count: { appointments: 1 }, status: 'BOOKED' }),
      );
      await expectAppError(
        service.hold('s1', {}, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'SLOT_UNAVAILABLE',
      );
    });

    it('release: only the holder or a user with slot.write', async () => {
      prisma.slot.findUnique.mockResolvedValue(
        view({
          status: 'HELD',
          heldBy: 'other',
          heldUntil: new Date('2026-12-04T08:05:00Z'),
        }),
      );
      await expectAppError(service.release('s1', ADMIN_ACTOR), 'FORBIDDEN');
      await expect(
        service.release('s1', {
          ...ADMIN_ACTOR,
          permissions: [PERM.slotWrite],
        }),
      ).resolves.toBeDefined();
      prisma.slot.findUnique.mockResolvedValue(view());
      await expectAppError(
        service.release('s1', ADMIN_ACTOR),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });

    it('block refuses a slot with appointments; unblock refuses a schedule block', async () => {
      prisma.appointment.count.mockResolvedValue(1);
      await expectAppError(
        service.block('s1', { reason: 'Device', version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'SLOT_HAS_APPOINTMENTS',
      );
      prisma.slot.findUnique.mockResolvedValue(
        view({ status: 'BLOCKED', blockReason: SCHEDULE_BLOCK }),
      );
      await expectAppError(
        service.unblock('s1', 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'SCHEDULE_BLOCKED',
      );
      prisma.slot.findUnique.mockResolvedValue(
        view({ status: 'BLOCKED', blockReason: 'Device' }),
      );
      await expect(
        service.unblock('s1', 1, ADMIN_ACTOR),
      ).resolves.toBeDefined();
    });

    it('generate refuses a range in the past', async () => {
      await expectAppError(
        service.generate({ from: '2026-11-01', to: '2026-11-10' }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'DATE_IN_PAST',
      );
    });
  });
});
