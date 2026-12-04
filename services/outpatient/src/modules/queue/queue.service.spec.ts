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
import { QueueService } from './queue.service';

const TODAY = new Date('2026-12-04T00:00:00Z');
const PATIENT = 'a98178fc-ad5b-4730-a795-a2c3b4e039a7';

function entry(over: Record<string, unknown> = {}) {
  return {
    id: 'q1',
    appointmentId: 'a1',
    patientId: PATIENT,
    patientName: 'مريضة',
    clinicId: 'c1',
    doctorProfileId: 'd1',
    queueDate: TODAY,
    queueNo: 3,
    priority: 'NORMAL',
    state: 'WAITING',
    checkedInAt: new Date('2026-12-04T07:40:00Z'),
    calledAt: null,
    startedAt: null,
    completedAt: null,
    leftReason: null,
    rowVersion: 1,
    clinic: { nameAr: 'عيادة' },
    doctorProfile: { displayNameAr: 'د. تجريبي' },
    appointment: { startsAt: new Date('2026-12-04T08:00:00Z') },
    ...over,
  };
}

describe('QueueService', () => {
  let prisma: PrismaMock;
  let booking: BookingService;
  let service: QueueService;

  beforeEach(() => {
    prisma = createPrismaMock();
    const clock = fixedClock();
    booking = new BookingService(clock, new SlotEngine(clock));
    service = new QueueService(prisma, idempotencyMock(prisma), booking, clock);
    prisma.queueEntry.findUnique.mockResolvedValue(entry());
    prisma.queueEntry.findUniqueOrThrow.mockResolvedValue(entry());
    prisma.queueEntry.updateMany.mockResolvedValue({ count: 1 });
    prisma.queueEntry.findFirst.mockResolvedValue(null);
    prisma.appointment.updateMany.mockResolvedValue({ count: 1 });
  });

  describe('walk-in', () => {
    const dto = {
      patientId: PATIENT,
      patientName: 'مريضة',
      clinicId: 'c1',
      doctorProfileId: 'd1',
    };
    const dc = {
      active: true,
      doctorProfile: { active: true },
      clinic: { active: true },
    };

    it('adds a walk-in with the next number and writes PatientCheckedIn (walkIn true)', async () => {
      prisma.doctorClinic.findUnique.mockResolvedValue(dc);
      jest.spyOn(booking, 'nextQueueNo').mockResolvedValue(5);
      prisma.queueEntry.create.mockResolvedValue(
        entry({ id: 'q5', appointmentId: null, appointment: null, queueNo: 5 }),
      );
      const r = await service.walkIn(dto, ADMIN_ACTOR, KEY);
      expect(r).toMatchObject({ queueNo: 5, walkIn: true, waitedMinutes: 20 });
      const payload = (
        prisma.outboxEvent.create.mock.calls[0][0] as {
          data: { payload: Record<string, unknown> };
        }
      ).data.payload;
      expect(payload).toMatchObject({ walkIn: true, appointmentId: null });
    });

    it('422 DOCTOR_NOT_IN_CLINIC, 422 INVALID_STATE for an inactive doctor, 409 ALREADY_IN_QUEUE', async () => {
      prisma.doctorClinic.findUnique.mockResolvedValue(null);
      await expectAppError(
        service.walkIn(dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'DOCTOR_NOT_IN_CLINIC',
      );
      prisma.doctorClinic.findUnique.mockResolvedValue({
        ...dc,
        doctorProfile: { active: false },
      });
      await expectAppError(
        service.walkIn(dto, ADMIN_ACTOR, KEY),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
      prisma.doctorClinic.findUnique.mockResolvedValue(dc);
      prisma.queueEntry.findFirst.mockResolvedValue({ id: 'q1', queueNo: 3 });
      await expectAppError(
        service.walkIn(dto, ADMIN_ACTOR, KEY),
        'CONFLICT',
        'ALREADY_IN_QUEUE',
      );
    });
  });

  describe('state moves', () => {
    it('call: WAITING → CALLED', async () => {
      await service.call('q1', 1, ADMIN_ACTOR);
      expect(prisma.queueEntry.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ state: 'CALLED' }),
        }),
      );
    });

    it('requeue is only possible from CALLED', async () => {
      await expectAppError(
        service.requeue('q1', 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });

    it('start moves the appointment to IN_CONSULTATION, and 409 DOCTOR_BUSY when another patient is inside', async () => {
      await service.start('q1', 1, ADMIN_ACTOR);
      expect(prisma.appointment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'a1', status: 'ARRIVED' },
          data: expect.objectContaining({ status: 'IN_CONSULTATION' }),
        }),
      );
      expect(prisma.appointmentEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ event: 'STARTED' }),
        }),
      );
      prisma.queueEntry.findFirst.mockResolvedValue({ id: 'q2', queueNo: 2 });
      await expectAppError(
        service.start('q1', 1, ADMIN_ACTOR),
        'CONFLICT',
        'DOCTOR_BUSY',
      );
    });

    it('complete is only possible from IN_CONSULTATION and completes the appointment', async () => {
      await expectAppError(
        service.complete('q1', 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
      prisma.queueEntry.findUnique.mockResolvedValue(
        entry({ state: 'IN_CONSULTATION' }),
      );
      await service.complete('q1', 1, ADMIN_ACTOR);
      expect(prisma.appointment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'COMPLETED' }),
        }),
      );
    });

    it('leave cancels the arrived appointment with the reason', async () => {
      prisma.appointment.findUniqueOrThrow.mockResolvedValue({
        id: 'a1',
        status: 'ARRIVED',
        startsAt: new Date(),
        patientId: PATIENT,
      });
      await service.leave(
        'q1',
        { reason: 'Could not wait', version: 1 },
        ADMIN_ACTOR,
      );
      expect(prisma.appointment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'CANCELLED' }),
        }),
      );
      expect(prisma.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ eventType: 'AppointmentCancelled' }),
        }),
      );
    });

    it("422 NOT_TODAY for yesterday's queue, 409 VERSION_STALE for an old version, 404 for an unknown entry", async () => {
      prisma.queueEntry.findUnique.mockResolvedValue(
        entry({ queueDate: new Date('2026-12-03T00:00:00Z') }),
      );
      await expectAppError(
        service.call('q1', 1, ADMIN_ACTOR),
        'BUSINESS_RULE',
        'NOT_TODAY',
      );
      prisma.queueEntry.findUnique.mockResolvedValue(entry());
      await expectAppError(
        service.call('q1', 7, ADMIN_ACTOR),
        'CONFLICT',
        'VERSION_STALE',
      );
      prisma.queueEntry.findUnique.mockResolvedValue(null);
      await expectAppError(service.call('q1', 1, ADMIN_ACTOR), 'NOT_FOUND');
    });

    it('priority can change only while waiting or called', async () => {
      await service.setPriority(
        'q1',
        { priority: 'URGENT', version: 1 },
        ADMIN_ACTOR,
      );
      prisma.queueEntry.findUnique.mockResolvedValue(entry({ state: 'DONE' }));
      await expectAppError(
        service.setPriority(
          'q1',
          { priority: 'URGENT', version: 1 },
          ADMIN_ACTOR,
        ),
        'BUSINESS_RULE',
        'INVALID_STATE',
      );
    });
  });

  describe('reads', () => {
    it('the display shows numbers and doctors only (no patient names)', async () => {
      prisma.clinic.findUnique.mockResolvedValue({ nameAr: 'عيادة' });
      prisma.queueEntry.findMany
        .mockResolvedValueOnce([entry({ state: 'CALLED' })])
        .mockResolvedValueOnce([entry({ queueNo: 4 })]);
      const d = await service.display('c1');
      expect(JSON.stringify(d)).not.toContain('مريضة');
      expect(d.now[0]).toEqual({
        queueNo: 3,
        doctorNameAr: 'د. تجريبي',
        state: 'CALLED',
      });
    });

    it('the day list needs a clinic or a doctor', async () => {
      await expectAppError(service.dayList({}), 'VALIDATION_FAILED');
    });
  });
});
