import { PERM } from '../../common/permissions';
import {
  ADMIN_ACTOR,
  createPrismaMock,
  expectAppError,
  fixedClock,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { BookingService, type BookingInput } from './booking.service';
import { SlotEngine } from './slot-engine.service';

const SLOT = 'a0000000-0000-4000-8000-000000000001';
const TYPE = 'a0000000-0000-4000-8000-000000000002';
const PATIENT = 'a98178fc-ad5b-4730-a795-a2c3b4e039a7';

function slot(over: Record<string, unknown> = {}) {
  return {
    id: SLOT,
    startsAt: new Date('2026-12-07T07:00:00Z'),
    endsAt: new Date('2026-12-07T07:15:00Z'),
    status: 'OPEN',
    capacity: 1,
    heldBy: null,
    heldUntil: null,
    scheduleTemplateId: 't1',
    scheduleTemplate: { maxOverbook: 1 },
    doctorClinic: {
      active: true,
      clinicId: 'c1',
      doctorProfileId: 'd1',
      doctorProfile: { active: true },
      clinic: { active: true },
    },
    ...over,
  };
}

const input = (over: Partial<BookingInput> = {}): BookingInput => ({
  slotId: SLOT,
  typeId: TYPE,
  patientId: PATIENT,
  patientName: 'مريضة تجريبية',
  source: 'RECEPTION',
  ...over,
});

describe('BookingService', () => {
  let prisma: PrismaMock;
  let service: BookingService;

  beforeEach(() => {
    prisma = createPrismaMock();
    const clock = fixedClock();
    const engine = new SlotEngine(clock);
    jest.spyOn(engine, 'recount').mockResolvedValue();
    service = new BookingService(clock, engine);
    prisma.slot.findUnique.mockResolvedValue(slot());
    prisma.appointmentType.findUnique.mockResolvedValue({
      id: TYPE,
      active: true,
    });
    prisma.appointment.findFirst.mockResolvedValue(null);
    prisma.appointment.count.mockResolvedValue(0);
    prisma.appointment.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'appt-1',
        status: 'BOOKED',
        ...data,
      }),
    );
  });

  it('books a free slot, locks the row first, and writes the event, audit and outbox', async () => {
    const a = await service.book(prisma, input(), ADMIN_ACTOR);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(a.overbooked).toBe(false);
    expect(prisma.appointmentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ event: 'BOOKED' }),
      }),
    );
    expect(prisma.auditEvent.create).toHaveBeenCalled();
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'AppointmentBooked' }),
      }),
    );
  });

  it('does not emit AppointmentBooked for a reschedule (AppointmentRescheduled is emitted by the caller)', async () => {
    await service.book(
      prisma,
      input({ rescheduledFrom: 'old-1' }),
      ADMIN_ACTOR,
    );
    expect(prisma.outboxEvent.create).not.toHaveBeenCalled();
  });

  it('404 when the slot does not exist', async () => {
    prisma.slot.findUnique.mockResolvedValue(null);
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'NOT_FOUND',
    );
  });

  it('422 SLOT_IN_PAST for a slot that already started', async () => {
    prisma.slot.findUnique.mockResolvedValue(
      slot({ startsAt: new Date('2026-12-04T07:00:00Z') }),
    );
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'BUSINESS_RULE',
      'SLOT_IN_PAST',
    );
  });

  it('422 SLOT_UNAVAILABLE for a blocked slot or an inactive doctor', async () => {
    prisma.slot.findUnique.mockResolvedValue(slot({ status: 'BLOCKED' }));
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'BUSINESS_RULE',
      'SLOT_UNAVAILABLE',
    );
    prisma.slot.findUnique.mockResolvedValue(
      slot({
        doctorClinic: {
          ...slot().doctorClinic,
          doctorProfile: { active: false },
        },
      }),
    );
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'BUSINESS_RULE',
      'SLOT_UNAVAILABLE',
    );
  });

  it('409 SLOT_HELD when another user holds the slot, but the holder can book it', async () => {
    prisma.slot.findUnique.mockResolvedValue(
      slot({
        status: 'HELD',
        heldBy: 'other-user',
        heldUntil: new Date('2026-12-04T08:05:00Z'),
      }),
    );
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'CONFLICT',
      'SLOT_HELD',
    );
    prisma.slot.findUnique.mockResolvedValue(
      slot({
        status: 'HELD',
        heldBy: ADMIN_ACTOR.userId,
        heldUntil: new Date('2026-12-04T08:05:00Z'),
      }),
    );
    await expect(
      service.book(prisma, input(), ADMIN_ACTOR),
    ).resolves.toBeDefined();
    expect(prisma.slot.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ heldBy: null }),
      }),
    );
  });

  it('an expired hold of another user does not block the booking', async () => {
    prisma.slot.findUnique.mockResolvedValue(
      slot({
        status: 'HELD',
        heldBy: 'other-user',
        heldUntil: new Date('2026-12-04T07:59:00Z'),
      }),
    );
    await expect(
      service.book(prisma, input(), ADMIN_ACTOR),
    ).resolves.toBeDefined();
  });

  it('404 for an unknown type and 422 TYPE_INACTIVE for a retired one', async () => {
    prisma.appointmentType.findUnique.mockResolvedValue(null);
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'NOT_FOUND',
    );
    prisma.appointmentType.findUnique.mockResolvedValue({
      id: TYPE,
      active: false,
    });
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'BUSINESS_RULE',
      'TYPE_INACTIVE',
    );
  });

  it('409 PATIENT_TIME_CONFLICT when the patient already has an overlapping appointment', async () => {
    prisma.appointment.findFirst.mockResolvedValue({
      id: 'other',
      startsAt: new Date('2026-12-07T07:00:00Z'),
      clinicId: 'c2',
    });
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'CONFLICT',
      'PATIENT_TIME_CONFLICT',
    );
  });

  it('409 SLOT_FULL when the slot is booked and overbook is not asked', async () => {
    prisma.appointment.count.mockResolvedValue(1);
    await expectAppError(
      service.book(prisma, input(), ADMIN_ACTOR),
      'CONFLICT',
      'SLOT_FULL',
    );
  });

  it('403 when overbooking without the overbook permission', async () => {
    prisma.appointment.count.mockResolvedValue(1);
    await expectAppError(
      service.book(prisma, input({ overbook: true }), ADMIN_ACTOR),
      'FORBIDDEN',
    );
  });

  it('overbooks within the session limit, then 422 OVERBOOK_LIMIT_REACHED', async () => {
    const actor = { ...ADMIN_ACTOR, permissions: [PERM.appointmentOverbook] };
    prisma.appointment.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const a = await service.book(prisma, input({ overbook: true }), actor);
    expect(a.overbooked).toBe(true);
    prisma.appointment.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    await expectAppError(
      service.book(prisma, input({ overbook: true }), actor),
      'BUSINESS_RULE',
      'OVERBOOK_LIMIT_REACHED',
    );
  });

  it('400 when an IVF stage is sent without its cycle', async () => {
    await expectAppError(
      service.book(prisma, input({ ivfStageId: 'x' }), ADMIN_ACTOR),
      'VALIDATION_FAILED',
    );
  });

  it('nextQueueNo takes an advisory lock and continues after the last number', async () => {
    prisma.queueEntry.findFirst.mockResolvedValue({ queueNo: 7 });
    await expect(
      service.nextQueueNo(prisma, 'd1', new Date('2026-12-04T00:00:00Z')),
    ).resolves.toBe(8);
    expect(prisma.$executeRaw).toHaveBeenCalled();
    prisma.queueEntry.findFirst.mockResolvedValue(null);
    await expect(
      service.nextQueueNo(prisma, 'd1', new Date('2026-12-04T00:00:00Z')),
    ).resolves.toBe(1);
  });
});
