import {
  ADMIN_ACTOR,
  createPrismaMock,
  expectAppError,
  fixedClock,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { BookingService } from '../core/booking.service';
import { SlotEngine } from '../core/slot-engine.service';
import { RemindersService } from './reminders.service';
import { WaitlistService } from './waitlist.service';

const PATIENT = 'a98178fc-ad5b-4730-a795-a2c3b4e039a7';
const d = (s: string) => new Date(`${s}T00:00:00Z`);

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'w1',
    patientId: PATIENT,
    patientName: 'مريضة',
    patientPhone: null,
    clinicId: 'c1',
    doctorProfileId: 'd1',
    desiredFrom: d('2026-12-05'),
    desiredTo: d('2026-12-10'),
    status: 'WAITING',
    notes: null,
    appointmentId: null,
    createdAt: new Date('2026-12-04T07:00:00Z'),
    rowVersion: 1,
    clinic: { nameAr: 'عيادة' },
    doctorProfile: { displayNameAr: 'د. تجريبي' },
    ...over,
  };
}

describe('WaitlistService', () => {
  let prisma: PrismaMock;
  let booking: BookingService;
  let service: WaitlistService;
  const dto = {
    patientId: PATIENT,
    patientName: 'مريضة',
    clinicId: 'c1',
    doctorProfileId: 'd1',
    desiredFrom: '2026-12-05',
    desiredTo: '2026-12-10',
  };

  beforeEach(() => {
    prisma = createPrismaMock();
    const clock = fixedClock();
    booking = new BookingService(clock, new SlotEngine(clock));
    service = new WaitlistService(
      prisma,
      idempotencyMock(prisma),
      booking,
      clock,
    );
    prisma.clinic.findUnique.mockResolvedValue({ id: 'c1', active: true });
    prisma.doctorClinic.findUnique.mockResolvedValue({
      active: true,
      doctorProfile: { active: true },
    });
    prisma.waitlistEntry.findFirst.mockResolvedValue(null);
    prisma.waitlistEntry.create.mockResolvedValue(row());
    prisma.waitlistEntry.findUnique.mockResolvedValue(row());
    prisma.waitlistEntry.findUniqueOrThrow.mockResolvedValue(row());
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });
  });

  it('adds an entry and writes an audit event', async () => {
    await expect(service.create(dto, ADMIN_ACTOR, KEY)).resolves.toMatchObject({
      status: 'WAITING',
      desiredFrom: '2026-12-05',
    });
    expect(prisma.auditEvent.create).toHaveBeenCalled();
  });

  it('refuses past days, inverted or too long windows, an inactive clinic, a doctor outside the clinic and duplicates', async () => {
    await expectAppError(
      service.create({ ...dto, desiredFrom: '2026-12-01' }, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'DATE_IN_PAST',
    );
    await expectAppError(
      service.create({ ...dto, desiredTo: '2026-12-04' }, ADMIN_ACTOR, KEY),
      'VALIDATION_FAILED',
    );
    await expectAppError(
      service.create({ ...dto, desiredTo: '2027-06-01' }, ADMIN_ACTOR, KEY),
      'VALIDATION_FAILED',
    );
    prisma.clinic.findUnique.mockResolvedValueOnce({ id: 'c1', active: false });
    await expectAppError(
      service.create(dto, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'CLINIC_INACTIVE',
    );
    prisma.doctorClinic.findUnique.mockResolvedValueOnce(null);
    await expectAppError(
      service.create(dto, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'DOCTOR_NOT_IN_CLINIC',
    );
    prisma.waitlistEntry.findFirst.mockResolvedValueOnce({ id: 'w0' });
    await expectAppError(
      service.create(dto, ADMIN_ACTOR, KEY),
      'CONFLICT',
      'DUPLICATE',
    );
  });

  it('shows a WAITING entry whose days have passed as EXPIRED', async () => {
    prisma.waitlistEntry.findUnique.mockResolvedValue(
      row({ desiredTo: d('2026-12-03') }),
    );
    await expect(service.get('w1')).resolves.toMatchObject({
      status: 'EXPIRED',
    });
  });

  it('follow-up: only during or after the consultation, window from today + afterDays', async () => {
    prisma.appointment.findUnique.mockResolvedValue({
      id: 'a1',
      status: 'BOOKED',
    });
    await expectAppError(
      service.followUp('a1', { afterDays: 14 }, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'INVALID_STATE',
    );
    prisma.appointment.findUnique.mockResolvedValue({
      id: 'a1',
      status: 'COMPLETED',
      patientId: PATIENT,
      patientName: 'مريضة',
      patientPhone: null,
      clinicId: 'c1',
      doctorProfileId: 'd1',
    });
    await service.followUp(
      'a1',
      { afterDays: 14, windowDays: 3 },
      ADMIN_ACTOR,
      KEY,
    );
    expect(prisma.waitlistEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          desiredFrom: d('2026-12-18'),
          desiredTo: d('2026-12-20'),
        }),
      }),
    );
  });

  it('books from the waitlist only into a slot that fits, then marks the entry BOOKED', async () => {
    const slot = (over: Record<string, unknown>) => ({
      id: 's1',
      startsAt: new Date('2026-12-07T07:00:00Z'),
      doctorClinic: { clinicId: 'c1', doctorProfileId: 'd1' },
      ...over,
    });
    prisma.slot.findUnique.mockResolvedValue(
      slot({ startsAt: new Date('2026-12-20T07:00:00Z') }),
    );
    await expectAppError(
      service.book(
        'w1',
        { slotId: 's1', typeId: 't1', version: 1 },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'SLOT_OUTSIDE_WAITLIST',
    );
    prisma.slot.findUnique.mockResolvedValue(
      slot({ doctorClinic: { clinicId: 'c1', doctorProfileId: 'other' } }),
    );
    await expectAppError(
      service.book(
        'w1',
        { slotId: 's1', typeId: 't1', version: 1 },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'SLOT_OUTSIDE_WAITLIST',
    );

    prisma.slot.findUnique.mockResolvedValue(slot({}));
    jest.spyOn(booking, 'book').mockResolvedValue({ id: 'a9' } as never);
    prisma.appointment.findUniqueOrThrow.mockResolvedValue({
      id: 'a9',
      patientId: PATIENT,
      startsAt: new Date('2026-12-07T07:00:00Z'),
      bookedAt: new Date(),
      clinic: { nameAr: 'x' },
      doctorProfile: { displayNameAr: 'y' },
      type: { code: 'FOLLOW_UP', nameAr: 'z' },
      slot: { endsAt: new Date('2026-12-07T07:15:00Z') },
      queueEntries: [],
      rowVersion: 1,
    });
    await service.book(
      'w1',
      { slotId: 's1', typeId: 't1', version: 1 },
      ADMIN_ACTOR,
    );
    expect(prisma.waitlistEntry.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'BOOKED',
          appointmentId: 'a9',
        }),
      }),
    );
  });

  it('cancel works only for WAITING entries', async () => {
    await service.cancel('w1', 1, ADMIN_ACTOR);
    prisma.waitlistEntry.findUnique.mockResolvedValue(
      row({ status: 'BOOKED' }),
    );
    await expectAppError(
      service.cancel('w1', 1, ADMIN_ACTOR),
      'BUSINESS_RULE',
      'INVALID_STATE',
    );
  });

  it('matching slots are empty for an entry that is no longer waiting', async () => {
    prisma.waitlistEntry.findUnique.mockResolvedValue(
      row({ status: 'CANCELLED' }),
    );
    await expect(service.matchingSlots('w1')).resolves.toEqual([]);
  });
});

describe('RemindersService', () => {
  let prisma: PrismaMock;
  let service: RemindersService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new RemindersService(
      prisma,
      idempotencyMock(prisma),
      fixedClock(),
    );
  });

  it('refuses a duplicate rule and an unknown clinic', async () => {
    prisma.clinic.findUnique.mockResolvedValue(null);
    await expectAppError(
      service.create(
        { clinicId: 'c1', hoursBefore: 24, channel: 'SMS' },
        ADMIN_ACTOR,
        KEY,
      ),
      'NOT_FOUND',
    );
    prisma.clinic.findUnique.mockResolvedValue({ id: 'c1' });
    prisma.reminderRule.findUnique.mockResolvedValue({ id: 'r0' });
    await expectAppError(
      service.create(
        { clinicId: 'c1', hoursBefore: 24, channel: 'SMS' },
        ADMIN_ACTOR,
        KEY,
      ),
      'CONFLICT',
      'DUPLICATE',
    );
  });

  it('update needs a field', async () => {
    await expectAppError(
      service.update('r1', { version: 1 }, ADMIN_ACTOR),
      'BUSINESS_RULE',
      'NOTHING_TO_UPDATE',
    );
  });

  it('lists due reminders with the platform notification body, flags missing phones', async () => {
    prisma.reminderRule.findMany.mockResolvedValue([
      {
        id: 'r1',
        clinicId: 'c1',
        hoursBefore: 24,
        channel: 'SMS',
        clinic: { nameAr: 'عيادة' },
      },
    ]);
    prisma.appointment.findMany.mockResolvedValue([
      {
        id: 'a1',
        patientId: PATIENT,
        patientPhone: '+201000000004',
        startsAt: new Date('2026-12-05T08:30:00Z'),
      },
      {
        id: 'a2',
        patientId: PATIENT,
        patientPhone: null,
        startsAt: new Date('2026-12-05T08:15:00Z'),
      },
    ]);
    const r = await service.due({});
    expect(r.map((x) => x.appointmentId)).toEqual(['a2', 'a1']);
    expect(r[1]).toMatchObject({
      sendAt: '2026-12-04T08:30:00.000Z',
      skipped: null,
      notification: {
        templateCode: 'APPOINTMENT_REMINDER',
        params: { date: '2026-12-05', time: '10:30' },
        requestedByService: 'outpatient',
      },
    });
    expect(r[0].skipped).toBe('NO_PHONE');
    const where = (
      prisma.appointment.findMany.mock.calls[0][0] as {
        where: { startsAt: { gte: Date } };
      }
    ).where;
    expect(where.startsAt.gte.toISOString()).toBe('2026-12-05T08:00:00.000Z');
  });

  it('refuses a bad or too long window', async () => {
    await expectAppError(service.due({ from: 'nope' }), 'VALIDATION_FAILED');
    await expectAppError(
      service.due({ from: '2026-12-05T00:00:00Z', to: '2026-12-04T00:00:00Z' }),
      'VALIDATION_FAILED',
    );
    await expectAppError(
      service.due({ from: '2026-12-01T00:00:00Z', to: '2026-12-20T00:00:00Z' }),
      'VALIDATION_FAILED',
    );
  });
});
