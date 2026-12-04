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
import { BookingService } from '../core/booking.service';
import { SlotEngine } from '../core/slot-engine.service';
import { AppointmentsService } from './appointments.service';

const ID = 'b063abac-57a6-4072-aff4-a6101f24e381';
const PATIENT = 'a98178fc-ad5b-4730-a795-a2c3b4e039a7';

/** today is 2026-12-04 10:00 Cairo (08:00Z) in fixedClock() */
function appt(over: Record<string, unknown> = {}) {
  return {
    id: ID,
    patientId: PATIENT,
    patientName: 'مريضة تجريبية ٤',
    patientPhone: '+201000000004',
    clinicId: 'c1',
    doctorProfileId: 'd1',
    typeId: 'type1',
    slotId: 'slot1',
    startsAt: new Date('2026-12-04T09:00:00Z'),
    status: 'BOOKED',
    overbooked: false,
    bookedBy: ADMIN_ACTOR.userId,
    bookedAt: new Date('2026-12-01T09:00:00Z'),
    source: 'RECEPTION',
    cancelReason: null,
    rescheduledFrom: null,
    ivfCycleId: null,
    ivfStageId: null,
    notes: null,
    rowVersion: 1,
    clinic: { nameAr: 'عيادة' },
    doctorProfile: { displayNameAr: 'د. تجريبي' },
    type: { code: 'NEW_VISIT', nameAr: 'كشف جديد' },
    slot: { endsAt: new Date('2026-12-04T09:15:00Z') },
    queueEntries: [],
    ...over,
  };
}

describe('AppointmentsService', () => {
  let prisma: PrismaMock;
  let booking: BookingService;
  let engine: SlotEngine;
  let service: AppointmentsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    const clock = fixedClock();
    engine = new SlotEngine(clock);
    jest.spyOn(engine, 'recount').mockResolvedValue();
    booking = new BookingService(clock, engine);
    service = new AppointmentsService(
      prisma,
      idempotencyMock(prisma),
      booking,
      engine,
      clock,
      configMock(),
    );
    prisma.appointment.findUnique.mockResolvedValue(appt());
    prisma.appointment.findUniqueOrThrow.mockResolvedValue(appt());
    prisma.appointment.updateMany.mockResolvedValue({ count: 1 });
    prisma.waitlistEntry.findMany.mockResolvedValue([]);
  });

  describe('book', () => {
    it('needs an Idempotency-Key and goes through the booking service', async () => {
      const spy = jest
        .spyOn(booking, 'book')
        .mockResolvedValue(appt() as never);
      const dto = {
        slotId: 'slot1',
        typeId: 'type1',
        patientId: PATIENT,
        patientName: 'x',
      };
      await expectAppError(
        service.book(dto as never, ADMIN_ACTOR, undefined),
        'VALIDATION_FAILED',
      );
      await expect(
        service.book(dto as never, ADMIN_ACTOR, KEY),
      ).resolves.toMatchObject({
        id: ID,
        localDate: '2026-12-04',
        localTime: '11:00',
      });
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  describe('get', () => {
    it('404 for an unknown appointment', async () => {
      prisma.appointment.findUnique.mockResolvedValue(null);
      await expectAppError(service.get(ID), 'NOT_FOUND');
    });
  });

  describe('reschedule', () => {
    it('cancels the old appointment, books the new slot and writes AppointmentRescheduled', async () => {
      const spy = jest
        .spyOn(booking, 'book')
        .mockResolvedValue(
          appt({ id: 'new-1', slotId: 'slot2', rescheduledFrom: ID }) as never,
        );
      await service.reschedule(
        ID,
        { newSlotId: 'slot2', reason: 'Patient asked', version: 1 },
        ADMIN_ACTOR,
      );
      expect(prisma.appointment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'CANCELLED' }),
        }),
      );
      expect(spy).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ slotId: 'slot2', rescheduledFrom: ID }),
        ADMIN_ACTOR,
      );
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'AppointmentRescheduled',
          }),
        }),
      );
    });

    it('422 SAME_SLOT, 409 VERSION_STALE and 422 INVALID_STATE', async () => {
      await expectAppError(
        service.reschedule(
          ID,
          { newSlotId: 'slot1', reason: 'x', version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'SAME_SLOT',
      );
      await expectAppError(
        service.reschedule(
          ID,
          { newSlotId: 'slot2', reason: 'x', version: 9 },
          ADMIN_ACTOR,
        ),
        'CONFLICT',
        'VERSION_STALE',
      );
      prisma.appointment.findUnique.mockResolvedValue(
        appt({ status: 'ARRIVED' }),
      );
      await expectAppError(
        service.reschedule(
          ID,
          { newSlotId: 'slot2', reason: 'x', version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });
  });

  describe('cancel', () => {
    it('frees the slot, writes AppointmentCancelled and lists waitlist matches for that day', async () => {
      prisma.waitlistEntry.findMany.mockResolvedValue([
        {
          id: 'w1',
          patientName: 'p',
          patientPhone: null,
          desiredFrom: new Date('2026-12-01T00:00:00Z'),
          desiredTo: new Date('2026-12-10T00:00:00Z'),
        },
      ]);
      const r = await service.cancel(
        ID,
        { reason: 'Travel', version: 1 },
        ADMIN_ACTOR,
      );
      expect(engine.recount).toHaveBeenCalledWith(prisma, 'slot1');
      expect(r.waitlistMatches).toEqual([
        expect.objectContaining({ id: 'w1', desiredFrom: '2026-12-01' }),
      ]);
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ eventType: 'AppointmentCancelled' }),
        }),
      );
    });

    it('cannot cancel an appointment that is already completed', async () => {
      prisma.appointment.findUnique.mockResolvedValue(
        appt({ status: 'COMPLETED' }),
      );
      await expectAppError(
        service.cancel(ID, { reason: 'x', version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });

    it('409 VERSION_STALE when another user changed it in between', async () => {
      prisma.appointment.updateMany.mockResolvedValue({ count: 0 });
      await expectAppError(
        service.cancel(ID, { reason: 'x', version: 1 }, ADMIN_ACTOR),
        'CONFLICT',
        'VERSION_STALE',
      );
    });
  });

  describe('checkIn', () => {
    it('gives the next queue number, sets ARRIVED and writes PatientCheckedIn with the fee ids', async () => {
      jest.spyOn(booking, 'nextQueueNo').mockResolvedValue(4);
      prisma.queueEntry.create.mockResolvedValue({ id: 'q1' });
      prisma.doctorClinic.findUnique.mockResolvedValue({
        feeServiceId: 'fee-new',
        followupFeeServiceId: 'fee-fu',
      });
      prisma.appointmentType.findUnique.mockResolvedValue({
        code: 'NEW_VISIT',
        feeServiceId: null,
      });
      await service.checkIn(ID, { version: 1 }, ADMIN_ACTOR);
      expect(prisma.queueEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ queueNo: 4, priority: 'NORMAL' }),
        }),
      );
      expect(prisma.appointment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'ARRIVED' }),
        }),
      );
      const outbox = prisma.outboxEvent.create.mock.calls[0][0] as {
        data: { eventType: string; payload: Record<string, unknown> };
      };
      expect(outbox.data.eventType).toBe('PatientCheckedIn');
      expect(outbox.data.payload).toMatchObject({
        appointmentId: ID,
        queueNo: 4,
        walkIn: false,
      });
    });

    it('422 NOT_TODAY for an appointment on another day', async () => {
      prisma.appointment.findUnique.mockResolvedValue(
        appt({ startsAt: new Date('2026-12-07T07:00:00Z') }),
      );
      await expectAppError(
        service.checkIn(ID, { version: 1 }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'NOT_TODAY',
      );
    });
  });

  describe('no-show', () => {
    it('422 TOO_EARLY before the grace time, then allowed', async () => {
      await expectAppError(
        service.noShow(ID, 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'TOO_EARLY',
      );
      prisma.appointment.findUnique.mockResolvedValue(
        appt({ startsAt: new Date('2026-12-04T07:00:00Z') }),
      );
      await service.noShow(ID, 1, ADMIN_ACTOR);
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ eventType: 'AppointmentNoShow' }),
        }),
      );
    });

    it('markNoShows refuses a future date and marks only what is past the grace time', async () => {
      await expectAppError(
        service.markNoShows({ date: '2026-12-05' }, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'DATE_IN_FUTURE',
      );
      await expectAppError(
        service.markNoShows({ date: '2026-02-30' }, ADMIN_ACTOR),
        'VALIDATION_FAILED',
      );
      prisma.appointment.findMany.mockResolvedValue([
        appt({ startsAt: new Date('2026-12-04T06:00:00Z') }),
      ]);
      const r = await service.markNoShows({}, ADMIN_ACTOR);
      expect(r).toEqual({ marked: 1, appointmentIds: [ID] });
      const where = (
        prisma.appointment.findMany.mock.calls[0][0] as {
          where: { startsAt: { lt: Date } };
        }
      ).where;
      expect(where.startsAt.lt.toISOString()).toBe('2026-12-04T07:30:00.000Z');
    });
  });

  describe('slip', () => {
    it('returns the APPOINTMENT_SLIP values in local time and refuses a cancelled appointment', async () => {
      await expect(service.slip(ID)).resolves.toMatchObject({
        templateCode: 'APPOINTMENT_SLIP',
        data: { date: '2026-12-04', time: '11:00', queueNo: '-' },
      });
      prisma.appointment.findUnique.mockResolvedValue(
        appt({ status: 'CANCELLED' }),
      );
      await expectAppError(service.slip(ID), 'BUSINESS_RULE', 'INVALID_STATE');
    });
  });
});
