import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, KEY, type PrismaMock } from '../../../test/helpers/mocks';
import { PatientMergeService } from './patient-merge.service';

const pat = (id: string, over: Record<string, unknown> = {}) => ({
  id, mrn: `MRN-${id}`, fullNameAr: 'x', fullNameEn: null, nationalId: null, birthDate: new Date('1990-01-01'), sex: 'FEMALE', nationality: null, religion: null,
  maritalStatus: null, bloodGroup: null, phone: null, whatsapp: null, email: null, address: null, governorate: null, occupation: null, referralSource: null,
  status: 'ACTIVE', mergedIntoId: null, createdAt: new Date(), updatedAt: new Date(), rowVersion: 1, identifiers: [], relatedPersons: [], ...over,
});

describe('PatientMergeService', () => {
  let prisma: PrismaMock;
  let service: PatientMergeService;
  const dto = { keptId: 'k', mergedId: 'd', mergedVersion: 1 };

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new PatientMergeService(prisma, idempotencyMock(prisma));
    prisma.patient.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => pat(where.id));
    prisma.patient.findUniqueOrThrow.mockResolvedValue(pat('k'));
    prisma.visit.findMany.mockResolvedValue([]);
    prisma.couple.findMany.mockResolvedValue([]);
    prisma.patientIdentifier.updateMany.mockResolvedValue({ count: 2 });
    prisma.relatedPerson.updateMany.mockResolvedValue({ count: 1 });
    prisma.visit.updateMany.mockResolvedValue({ count: 3 });
    prisma.patient.updateMany.mockResolvedValue({ count: 1 });
    prisma.patientMergeLog.create.mockResolvedValue({ id: 'm1', at: new Date() });
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  it('moves identifiers, related persons and visits, marks the duplicate MERGED, logs, audits and emits PatientMerged', async () => {
    const out = await service.merge(dto, ADMIN_ACTOR, KEY);
    expect(out.moved).toEqual({ identifiers: 2, relatedPersons: 1, visits: 3 });
    expect(prisma.patient.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'd', rowVersion: 1 }, data: { status: 'MERGED', mergedIntoId: 'k' } });
    expect(prisma.patientMergeLog.create.mock.calls[0][0].data).toMatchObject({ keptId: 'k', mergedId: 'd', mergedBy: ADMIN_ACTOR.userId });
    expect(prisma.outboxEvent.create.mock.calls[0][0].data.eventType).toBe('PatientMerged');
  });

  it('refuses merging a patient into itself', () => {
    expect(() => service.merge({ keptId: 'a', mergedId: 'a', mergedVersion: 1 }, ADMIN_ACTOR, KEY)).toThrow();
  });

  it('is blocked by an open visit or an active couple of the duplicate (422 MERGE_BLOCKED)', async () => {
    prisma.visit.findMany.mockResolvedValue([{ id: 'v1' }]);
    await expectAppError(service.merge(dto, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'MERGE_BLOCKED');
    prisma.visit.findMany.mockResolvedValue([]);
    prisma.couple.findMany.mockResolvedValue([{ id: 'c1' }]);
    await expectAppError(service.merge(dto, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'MERGE_BLOCKED');
    expect(prisma.patientMergeLog.create).not.toHaveBeenCalled();
  });

  it('refuses already-merged patients, a stale version and an unknown patient', async () => {
    prisma.patient.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => pat(where.id, where.id === 'd' ? { status: 'MERGED', mergedIntoId: 'z' } : {}));
    await expectAppError(service.merge(dto, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'INVALID_STATE');
    prisma.patient.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => pat(where.id, { rowVersion: 7 }));
    await expectAppError(service.merge(dto, ADMIN_ACTOR, KEY), 'CONFLICT', 'VERSION_STALE');
    prisma.patient.findUnique.mockResolvedValue(null);
    await expectAppError(service.merge(dto, ADMIN_ACTOR, KEY), 'NOT_FOUND');
  });
});
