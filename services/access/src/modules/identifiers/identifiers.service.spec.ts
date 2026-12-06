import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, KEY, type PrismaMock } from '../../../test/helpers/mocks';
import { IdentifiersService } from './identifiers.service';

const idRow = (over: Record<string, unknown> = {}) => ({
  id: 'i1', patientId: 'p1', system: 'PAPER_FILE', value: 'PF-1', createdAt: new Date(), updatedAt: new Date(), rowVersion: 1, ...over,
});

describe('IdentifiersService', () => {
  let prisma: PrismaMock;
  let service: IdentifiersService;
  beforeEach(() => {
    prisma = createPrismaMock();
    service = new IdentifiersService(prisma, idempotencyMock(prisma));
    prisma.patient.findUnique.mockResolvedValue({ id: 'p1', status: 'ACTIVE', mergedIntoId: null, sex: 'FEMALE' });
    prisma.patientIdentifier.findUnique.mockResolvedValue(null);
    prisma.patientIdentifier.create.mockResolvedValue(idRow());
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  it('adds an identifier and writes an audit row', async () => {
    const out = await service.create('p1', { system: 'PAPER_FILE', value: 'PF-1' }, ADMIN_ACTOR, KEY);
    expect(out.value).toBe('PF-1');
    expect(prisma.auditEvent.create.mock.calls[0][0].data.action).toBe('PATIENT_IDENTIFIER_ADDED');
  });

  it('answers 409 DUPLICATE when the value exists in that system', async () => {
    prisma.patientIdentifier.findUnique.mockResolvedValue({ id: 'other' });
    await expectAppError(service.create('p1', { system: 'PAPER_FILE', value: 'PF-1' }, ADMIN_ACTOR, KEY), 'CONFLICT', 'DUPLICATE');
  });

  it('refuses a merged patient (422) and an unknown patient (404)', async () => {
    prisma.patient.findUnique.mockResolvedValue({ id: 'p1', status: 'MERGED', mergedIntoId: 'p2', sex: 'FEMALE' });
    await expectAppError(service.create('p1', { system: 'OTHER', value: 'x' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'INVALID_STATE');
    prisma.patient.findUnique.mockResolvedValue(null);
    await expectAppError(service.create('p1', { system: 'OTHER', value: 'x' }, ADMIN_ACTOR, KEY), 'NOT_FOUND');
  });

  it('update: stale version, same value and duplicate are refused; success bumps the version', async () => {
    prisma.patientIdentifier.findFirst.mockResolvedValue(idRow({ rowVersion: 2 }));
    await expectAppError(service.update('p1', 'i1', { value: 'PF-2', version: 1 }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
    prisma.patientIdentifier.findFirst.mockResolvedValue(idRow());
    await expectAppError(service.update('p1', 'i1', { value: 'PF-1', version: 1 }, ADMIN_ACTOR), 'BUSINESS_RULE', 'NOTHING_TO_UPDATE');
    prisma.patientIdentifier.findUnique.mockResolvedValue({ id: 'other' });
    await expectAppError(service.update('p1', 'i1', { value: 'PF-2', version: 1 }, ADMIN_ACTOR), 'CONFLICT', 'DUPLICATE');
    prisma.patientIdentifier.findUnique.mockResolvedValue(null);
    prisma.patientIdentifier.updateMany.mockResolvedValue({ count: 1 });
    prisma.patientIdentifier.findUniqueOrThrow.mockResolvedValue(idRow({ value: 'PF-2', rowVersion: 2 }));
    const out = await service.update('p1', 'i1', { value: 'PF-2', version: 1 }, ADMIN_ACTOR);
    expect(out.version).toBe(2);
  });
});
