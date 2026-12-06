import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, type PrismaMock } from '../../../test/helpers/mocks';
import { BedStatusService } from '../core/bed-status.service';
import { departureBlockers, statusFromClearances } from './stay-view';
import { StaysService } from './stays.service';

const T = new Date('2026-12-05T10:00:00Z');
const bed = (over: Record<string, unknown> = {}) => ({ id: 'b1', code: 'A', roomId: 'r1', currentStatus: 'VACANT', rowVersion: 1, room: { code: '101' }, ...over });
const stayRow = (over: Record<string, unknown> = {}) => ({
  id: 's1', visitId: 'v1', status: 'PLANNED', admissionReason: null, packageId: null, admittedAt: null, expectedDischargeAt: null, clinicalDischargeAt: null,
  financialClearAt: null, departedAt: null, dischargeCondition: null, rowVersion: 1, createdAt: T, updatedAt: T,
  visit: { patientId: 'p1', status: 'OPEN' }, companions: [], assignments: [], ...over,
});

describe('stay helpers', () => {
  it('statusFromClearances follows the two timestamps', () => {
    expect(statusFromClearances({ clinicalDischargeAt: null, financialClearAt: null })).toBe('ADMITTED');
    expect(statusFromClearances({ clinicalDischargeAt: T, financialClearAt: null })).toBe('CLINICALLY_DISCHARGED');
    expect(statusFromClearances({ clinicalDischargeAt: T, financialClearAt: T })).toBe('FIN_CLEARED');
  });
  it('departureBlockers lists what is missing, and nothing for finished stays', () => {
    expect(departureBlockers({ status: 'ADMITTED', clinicalDischargeAt: null, financialClearAt: null })).toEqual(['CLINICAL_DISCHARGE', 'FINANCIAL_CLEARANCE']);
    expect(departureBlockers({ status: 'ADMITTED', clinicalDischargeAt: T, financialClearAt: null })).toEqual(['FINANCIAL_CLEARANCE']);
    expect(departureBlockers({ status: 'DEPARTED', clinicalDischargeAt: null, financialClearAt: null })).toEqual([]);
  });
});

describe('StaysService', () => {
  let prisma: PrismaMock;
  let service: StaysService;
  beforeEach(() => {
    prisma = createPrismaMock();
    service = new StaysService(prisma, idempotencyMock(prisma), new BedStatusService());
    prisma.auditEvent.findFirst.mockResolvedValue(null);
    prisma.stay.updateMany.mockResolvedValue({ count: 1 });
    prisma.bed.updateMany.mockResolvedValue({ count: 1 });
    prisma.stay.findUniqueOrThrow.mockResolvedValue(stayRow({ status: 'ADMITTED', rowVersion: 2 }));
  });

  describe('admit', () => {
    beforeEach(() => {
      prisma.stay.findUnique.mockResolvedValue(stayRow());
      prisma.bed.findUnique.mockResolvedValue(bed());
    });

    it('moves the stay to ADMITTED, assigns the bed, occupies it and emits PatientAdmitted', async () => {
      const out = await service.admit('s1', { version: 1, bedId: 'b1' }, ADMIN_ACTOR);
      expect(out.status).toBe('ADMITTED');
      expect(prisma.stay.updateMany.mock.calls[0][0].where).toEqual({ id: 's1', rowVersion: 1, status: 'PLANNED' });
      expect(prisma.bedAssignment.create.mock.calls[0][0].data).toMatchObject({ stayId: 's1', bedId: 'b1', reason: 'ADMISSION' });
      expect(prisma.bed.updateMany.mock.calls[0][0].data.currentStatus).toBe('OCCUPIED');
      expect(prisma.bedStatusEvent.create.mock.calls[0][0].data).toMatchObject({ bedId: 'b1', status: 'OCCUPIED' });
      expect(prisma.outboxEvent.create.mock.calls[0][0].data.eventType).toBe('PatientAdmitted');
    });

    it('refuses a bed that is not VACANT (422 BED_NOT_AVAILABLE) and writes nothing', async () => {
      prisma.bed.findUnique.mockResolvedValue(bed({ currentStatus: 'OCCUPIED' }));
      await expectAppError(service.admit('s1', { version: 1, bedId: 'b1' }, ADMIN_ACTOR), 'BUSINESS_RULE', 'BED_NOT_AVAILABLE');
      expect(prisma.bedAssignment.create).not.toHaveBeenCalled();
    });

    it('answers 409 when the bed was taken by someone else a moment ago (guarded update matched 0 rows)', async () => {
      prisma.bed.updateMany.mockResolvedValue({ count: 0 });
      await expectAppError(service.admit('s1', { version: 1, bedId: 'b1' }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
    });

    it('refuses a stale version, a stay that is not PLANNED, a closed visit and an unknown stay', async () => {
      await expectAppError(service.admit('s1', { version: 9, bedId: 'b1' }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
      prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'ADMITTED' }));
      await expectAppError(service.admit('s1', { version: 1, bedId: 'b1' }, ADMIN_ACTOR), 'BUSINESS_RULE', 'INVALID_STATE');
      prisma.stay.findUnique.mockResolvedValue(stayRow({ visit: { patientId: 'p1', status: 'CLOSED' } }));
      await expectAppError(service.admit('s1', { version: 1, bedId: 'b1' }, ADMIN_ACTOR), 'BUSINESS_RULE', 'INVALID_STATE');
      prisma.stay.findUnique.mockResolvedValue(null);
      await expectAppError(service.admit('s1', { version: 1, bedId: 'b1' }, ADMIN_ACTOR), 'NOT_FOUND');
    });
  });

  describe('transfer', () => {
    beforeEach(() => {
      prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'ADMITTED' }));
      prisma.bedAssignment.findFirst.mockResolvedValue({ id: 'a1', stayId: 's1', bedId: 'b1', toTs: null, bed: bed({ currentStatus: 'OCCUPIED', room: { code: '101' } }) });
      prisma.bed.findUnique.mockResolvedValue(bed({ id: 'b2', code: 'B' }));
    });

    it('closes the old assignment, opens a new one, old bed → CLEANING, new bed → OCCUPIED, emits PatientTransferred', async () => {
      await service.transfer('s1', { version: 1, bedId: 'b2' }, ADMIN_ACTOR);
      expect(prisma.bedAssignment.update.mock.calls[0][0].where).toEqual({ id: 'a1' });
      expect(prisma.bedAssignment.create.mock.calls[0][0].data).toMatchObject({ bedId: 'b2', reason: 'TRANSFER' });
      const statuses = prisma.bedStatusEvent.create.mock.calls.map((c: any[]) => [c[0].data.bedId, c[0].data.status]);
      expect(statuses).toEqual([['b1', 'CLEANING'], ['b2', 'OCCUPIED']]);
      expect(prisma.outboxEvent.create.mock.calls[0][0].data.eventType).toBe('PatientTransferred');
    });

    it('refuses the same bed (422 SAME_BED)', async () => {
      await expectAppError(service.transfer('s1', { version: 1, bedId: 'b1' }, ADMIN_ACTOR), 'BUSINESS_RULE', 'SAME_BED');
    });
  });

  describe('discharge and departure', () => {
    const assignment = { id: 'a1', stayId: 's1', bedId: 'b1', toTs: null, bed: bed({ currentStatus: 'OCCUPIED' }) };
    beforeEach(() => prisma.bedAssignment.findFirst.mockResolvedValue(assignment));

    it('clinical discharge sets the status from the clearances and the bed to AWAITING_EXIT', async () => {
      prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'ADMITTED' }));
      await service.clinicalDischarge('s1', { version: 1, dischargeCondition: 'Stable' }, ADMIN_ACTOR);
      expect(prisma.stay.updateMany.mock.calls[0][0].data).toMatchObject({ status: 'CLINICALLY_DISCHARGED', dischargeCondition: 'Stable' });
      expect(prisma.bed.updateMany.mock.calls[0][0].data.currentStatus).toBe('AWAITING_EXIT');
    });

    it('financial clear works once, and both clearances give FIN_CLEARED', async () => {
      prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'CLINICALLY_DISCHARGED', clinicalDischargeAt: T }));
      await service.financialClear('s1', 1, ADMIN_ACTOR);
      expect(prisma.stay.updateMany.mock.calls[0][0].data.status).toBe('FIN_CLEARED');
      prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'ADMITTED', financialClearAt: T }));
      await expectAppError(service.financialClear('s1', 1, ADMIN_ACTOR), 'BUSINESS_RULE', 'INVALID_STATE');
    });

    it('departure is blocked and names the missing clearances (422 DEPARTURE_BLOCKED)', async () => {
      prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'ADMITTED' }));
      try {
        await service.depart('s1', 1, ADMIN_ACTOR);
        throw new Error('should have thrown');
      } catch (e: any) {
        expect(JSON.stringify(e.getResponse?.() ?? e)).toContain('FINANCIAL_CLEARANCE');
      }
      await expectAppError(service.depart('s1', 1, ADMIN_ACTOR), 'BUSINESS_RULE', 'DEPARTURE_BLOCKED');
      expect(prisma.stay.updateMany).not.toHaveBeenCalled();
    });

    it('departure with both clearances: DEPARTED, bed → CLEANING, PatientDeparted', async () => {
      prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'FIN_CLEARED', clinicalDischargeAt: T, financialClearAt: T, admittedAt: T }));
      await service.depart('s1', 1, ADMIN_ACTOR);
      expect(prisma.stay.updateMany.mock.calls[0][0].data.status).toBe('DEPARTED');
      expect(prisma.bed.updateMany.mock.calls[0][0].data.currentStatus).toBe('CLEANING');
      expect(prisma.outboxEvent.create.mock.calls[0][0].data.eventType).toBe('PatientDeparted');
    });
  });

  it('cancel only works on a PLANNED stay', async () => {
    prisma.stay.findUnique.mockResolvedValue(stayRow({ status: 'ADMITTED' }));
    await expectAppError(service.cancel('s1', 1, ADMIN_ACTOR), 'BUSINESS_RULE', 'INVALID_STATE');
    prisma.stay.findUnique.mockResolvedValue(stayRow());
    await service.cancel('s1', 1, ADMIN_ACTOR);
    expect(prisma.stay.updateMany.mock.calls[0][0].data.status).toBe('CANCELLED');
  });
});
