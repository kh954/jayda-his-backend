import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, KEY, type PrismaMock } from '../../../test/helpers/mocks';
import { VisitsService } from './visits.service';

const visit = (over: Record<string, unknown> = {}) => ({
  id: 'v1', patientId: 'p1', visitType: 'INPATIENT', specialtyId: null, attendingStaffId: null, referringDoctor: null, payerType: 'CASH', payerContractId: null,
  priceTierId: null, appointmentId: null, ivfCycleId: null, pregnancyEpisodeId: null, legacyVisitCode: null, status: 'OPEN',
  openedAt: new Date('2026-12-05T10:00:00Z'), closedAt: null, createdAt: new Date(), updatedAt: new Date(), rowVersion: 1, ...over,
});

describe('VisitsService', () => {
  let prisma: PrismaMock;
  let service: VisitsService;
  beforeEach(() => {
    prisma = createPrismaMock();
    service = new VisitsService(prisma, idempotencyMock(prisma));
    prisma.patient.findUnique.mockResolvedValue({ id: 'p1', status: 'ACTIVE', mergedIntoId: null, sex: 'FEMALE' });
    prisma.visit.findUnique.mockResolvedValue(null);
    prisma.visit.create.mockResolvedValue(visit());
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  it('opens a visit with audit and a VisitOpened event', async () => {
    const out = await service.open({ patientId: 'p1', visitType: 'INPATIENT' }, ADMIN_ACTOR, KEY);
    expect(out.status).toBe('OPEN');
    expect(prisma.outboxEvent.create.mock.calls[0][0].data.eventType).toBe('VisitOpened');
  });

  it('refuses an IVF cycle together with a pregnancy, a second visit for one appointment, and a merged patient', async () => {
    expect(() => service.open({ patientId: 'p1', visitType: 'INPATIENT', ivfCycleId: 'a', pregnancyEpisodeId: 'b' }, ADMIN_ACTOR, KEY)).toThrow();
    prisma.visit.findUnique.mockResolvedValue({ id: 'v0' });
    await expectAppError(service.open({ patientId: 'p1', visitType: 'OUTPATIENT', appointmentId: 'a1' }, ADMIN_ACTOR, KEY), 'CONFLICT', 'DUPLICATE');
    prisma.patient.findUnique.mockResolvedValue({ id: 'p1', status: 'MERGED', mergedIntoId: 'p2', sex: 'FEMALE' });
    await expectAppError(service.open({ patientId: 'p1', visitType: 'INPATIENT' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'INVALID_STATE');
  });

  describe('close', () => {
    beforeEach(() => {
      prisma.visit.findUnique.mockResolvedValue(visit());
      prisma.stay.findMany.mockResolvedValue([]);
      prisma.visit.updateMany.mockResolvedValue({ count: 1 });
      prisma.visit.findUniqueOrThrow.mockResolvedValue(visit({ status: 'CLOSED', closedAt: new Date(), rowVersion: 2 }));
    });

    it('closes an open visit', async () => {
      const out = await service.close('v1', 1, ADMIN_ACTOR);
      expect(out.status).toBe('CLOSED');
      expect(prisma.auditEvent.create.mock.calls[0][0].data.action).toBe('VISIT_CLOSED');
    });

    it('refuses while a stay is not finished (422 HAS_ACTIVE_STAY)', async () => {
      prisma.stay.findMany.mockResolvedValue([{ id: 's1', status: 'ADMITTED' }]);
      await expectAppError(service.close('v1', 1, ADMIN_ACTOR), 'BUSINESS_RULE', 'HAS_ACTIVE_STAY');
    });

    it('refuses a closed visit and a stale version', async () => {
      prisma.visit.findUnique.mockResolvedValue(visit({ status: 'CLOSED' }));
      await expectAppError(service.close('v1', 1, ADMIN_ACTOR), 'BUSINESS_RULE', 'INVALID_STATE');
      prisma.visit.findUnique.mockResolvedValue(visit({ rowVersion: 5 }));
      await expectAppError(service.close('v1', 1, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
    });
  });
});
