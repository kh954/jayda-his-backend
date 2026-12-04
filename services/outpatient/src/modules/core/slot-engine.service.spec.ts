import { dateToDb, timeToDb } from '../../common/utils/clock';
import {
  createPrismaMock,
  expectAppError,
  fixedClock,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { SCHEDULE_BLOCK, SlotEngine } from './slot-engine.service';

const DC = {
  id: 'dc1',
  doctorProfileId: 'd1',
  active: true,
  consultationMinutes: 15,
  doctorProfile: { active: true },
  clinic: { active: true },
};
// Monday 2026-12-07, 09:00-10:00 Cairo, 15-minute slots => 4 slots (07:00Z .. 07:45Z)
const TEMPLATE = {
  id: 't1',
  doctorClinicId: 'dc1',
  weekday: 1,
  startTime: timeToDb('09:00'),
  endTime: timeToDb('10:00'),
  slotMinutes: 15,
  validFrom: dateToDb('2026-12-01'),
  validTo: null,
};

describe('SlotEngine', () => {
  let prisma: PrismaMock;
  let engine: SlotEngine;

  beforeEach(() => {
    prisma = createPrismaMock();
    engine = new SlotEngine(fixedClock());
    prisma.doctorClinic.findMany.mockResolvedValue([DC]);
    prisma.scheduleTemplate.findMany.mockResolvedValue([TEMPLATE]);
    prisma.scheduleException.findMany.mockResolvedValue([]);
    prisma.slot.findMany.mockResolvedValue([]);
    prisma.slot.createMany.mockImplementation(
      async ({ data }: { data: unknown[] }) => ({ count: data.length }),
    );
  });

  it('creates the missing slots of a weekly session in hospital local time', async () => {
    const r = await engine.reconcile(prisma, '2026-12-07', '2026-12-07');
    expect(r.created).toBe(4);
    const data = (
      prisma.slot.createMany.mock.calls[0][0] as { data: { startsAt: Date }[] }
    ).data;
    expect(data[0].startsAt.toISOString()).toBe('2026-12-07T07:00:00.000Z');
    expect(data[3].startsAt.toISOString()).toBe('2026-12-07T07:45:00.000Z');
  });

  it('creates nothing on a day covered by leave', async () => {
    prisma.scheduleException.findMany.mockResolvedValue([
      {
        kind: 'LEAVE',
        doctorProfileId: 'd1',
        dateFrom: dateToDb('2026-12-07'),
        dateTo: dateToDb('2026-12-07'),
      },
    ]);
    const r = await engine.reconcile(prisma, '2026-12-07', '2026-12-07');
    expect(r.created).toBe(0);
  });

  it('a hospital-wide holiday (no doctor) also closes the day', async () => {
    prisma.scheduleException.findMany.mockResolvedValue([
      {
        kind: 'HOLIDAY',
        doctorProfileId: null,
        dateFrom: dateToDb('2026-12-07'),
        dateTo: dateToDb('2026-12-07'),
      },
    ]);
    expect(
      (await engine.reconcile(prisma, '2026-12-07', '2026-12-07')).created,
    ).toBe(0);
  });

  it('an extra session adds slots on a day without a template', async () => {
    prisma.scheduleException.findMany.mockResolvedValue([
      {
        kind: 'EXTRA_SESSION',
        doctorProfileId: 'd1',
        doctorClinicId: 'dc1',
        dateFrom: dateToDb('2026-12-08'),
        dateTo: dateToDb('2026-12-08'),
        startTime: timeToDb('17:00'),
        endTime: timeToDb('17:30'),
      },
    ]);
    expect(
      (await engine.reconcile(prisma, '2026-12-08', '2026-12-08')).created,
    ).toBe(2);
  });

  it('blocks empty slots the schedule no longer has and reports booked ones as conflicts', async () => {
    prisma.scheduleTemplate.findMany.mockResolvedValue([]);
    prisma.slot.findMany.mockResolvedValue([
      {
        id: 's1',
        doctorClinicId: 'dc1',
        startsAt: new Date('2026-12-07T07:00:00Z'),
        status: 'OPEN',
        capacity: 1,
        appointments: [],
      },
      {
        id: 's2',
        doctorClinicId: 'dc1',
        startsAt: new Date('2026-12-07T07:15:00Z'),
        status: 'BOOKED',
        capacity: 1,
        appointments: [
          {
            id: 'a1',
            startsAt: new Date('2026-12-07T07:15:00Z'),
            patientName: 'x',
          },
        ],
      },
    ]);
    const r = await engine.reconcile(prisma, '2026-12-07', '2026-12-07');
    expect(r.blocked).toBe(1);
    expect(prisma.slot.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 's1' },
        data: expect.objectContaining({ blockReason: SCHEDULE_BLOCK }),
      }),
    );
    expect(r.conflicts).toEqual([
      expect.objectContaining({ appointmentId: 'a1' }),
    ]);
  });

  it('reopens a slot blocked by the schedule when it is wanted again, but never touches a manual block', async () => {
    prisma.slot.findMany.mockResolvedValue([
      {
        id: 's1',
        doctorClinicId: 'dc1',
        startsAt: new Date('2026-12-07T07:00:00Z'),
        status: 'BLOCKED',
        blockReason: SCHEDULE_BLOCK,
        capacity: 1,
        appointments: [],
      },
      {
        id: 's2',
        doctorClinicId: 'dc1',
        startsAt: new Date('2026-12-07T07:15:00Z'),
        status: 'BLOCKED',
        blockReason: 'Equipment',
        capacity: 1,
        appointments: [],
      },
    ]);
    const r = await engine.reconcile(prisma, '2026-12-07', '2026-12-07');
    expect(r.reopened).toBe(1);
    expect(r.created).toBe(2);
    expect(prisma.slot.update).toHaveBeenCalledTimes(1);
  });

  it('never creates or changes past slots', async () => {
    // today 2026-12-04 10:00 Cairo; a Friday template 09:00-11:00 => only 10:00 onwards is created
    prisma.scheduleTemplate.findMany.mockResolvedValue([
      { ...TEMPLATE, weekday: 5, endTime: timeToDb('11:00') },
    ]);
    const r = await engine.reconcile(prisma, '2026-12-04', '2026-12-04');
    expect(r.created).toBe(3); // 10:15, 10:30, 10:45 (10:00 is "now", not after now)
  });

  it('an inactive doctor clinic wants no slots (all empty future slots get blocked)', async () => {
    prisma.doctorClinic.findMany.mockResolvedValue([{ ...DC, active: false }]);
    prisma.slot.findMany.mockResolvedValue([
      {
        id: 's1',
        doctorClinicId: 'dc1',
        startsAt: new Date('2026-12-07T07:00:00Z'),
        status: 'OPEN',
        capacity: 1,
        appointments: [],
      },
    ]);
    const r = await engine.reconcile(prisma, '2026-12-07', '2026-12-07');
    expect(r.created).toBe(0);
    expect(r.blocked).toBe(1);
  });

  it('recount marks a full slot BOOKED and leaves a block alone', async () => {
    prisma.slot.findUniqueOrThrow.mockResolvedValue({
      id: 's1',
      status: 'OPEN',
      capacity: 1,
      heldUntil: null,
    });
    prisma.appointment.count.mockResolvedValue(1);
    await engine.recount(prisma, 's1');
    expect(prisma.slot.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'BOOKED' }),
      }),
    );
    prisma.slot.update.mockClear();
    prisma.slot.findUniqueOrThrow.mockResolvedValue({
      id: 's1',
      status: 'BLOCKED',
      capacity: 1,
      heldUntil: null,
    });
    await engine.recount(prisma, 's1');
    expect(prisma.slot.update).not.toHaveBeenCalled();
  });

  it('assertNoFutureBookings refuses with the list of appointments', async () => {
    prisma.appointment.findMany.mockResolvedValue([
      { id: 'a1', startsAt: new Date('2026-12-07T07:00:00Z') },
    ]);
    prisma.appointment.count.mockResolvedValue(1);
    const e = await expectAppError(
      engine.assertNoFutureBookings(
        prisma,
        { doctorProfileId: 'd1' },
        'The doctor',
      ),
      'BUSINESS_RULE',
      'HAS_FUTURE_APPOINTMENTS',
    );
    expect(e.details).toMatchObject({ total: 1 });
    prisma.appointment.findMany.mockResolvedValue([]);
    await expect(
      engine.assertNoFutureBookings(prisma, {}, 'x'),
    ).resolves.toBeUndefined();
  });

  it('horizon covers today plus the configured weeks', () => {
    expect(engine.horizon(6)).toEqual({ from: '2026-12-04', to: '2027-01-15' });
  });
});
