import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, KEY, type PrismaMock } from '../../../test/helpers/mocks';
import { RelatedPersonsService } from './related-persons.service';

const rp = (over: Record<string, unknown> = {}) => ({
  id: 'r1', patientId: 'p1', relation: 'SPOUSE', fullName: 'زوج', nationalId: null, phone: null, isGuarantor: false, isConsentSignatory: false,
  linkedPatientId: null, createdAt: new Date(), updatedAt: new Date(), rowVersion: 1, ...over,
});

describe('RelatedPersonsService', () => {
  let prisma: PrismaMock;
  let service: RelatedPersonsService;
  beforeEach(() => {
    prisma = createPrismaMock();
    service = new RelatedPersonsService(prisma, idempotencyMock(prisma));
    prisma.patient.findUnique.mockResolvedValue({ id: 'p1', status: 'ACTIVE', mergedIntoId: null, sex: 'FEMALE' });
    prisma.relatedPerson.create.mockResolvedValue(rp());
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  it('creates a related person with false flags by default', async () => {
    await service.create('p1', { relation: 'SPOUSE', fullName: 'زوج' }, ADMIN_ACTOR, KEY);
    expect(prisma.relatedPerson.create.mock.calls[0][0].data).toMatchObject({ isGuarantor: false, isConsentSignatory: false });
  });

  it('refuses linking a patient to themselves and linking to a patient that does not exist (422)', async () => {
    await expectAppError(service.create('p1', { relation: 'SPOUSE', fullName: 'x', linkedPatientId: 'p1' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'SELF_LINK');
    prisma.patient.findUnique.mockResolvedValueOnce({ id: 'p1', status: 'ACTIVE', mergedIntoId: null, sex: 'FEMALE' }).mockResolvedValueOnce(null);
    await expectAppError(service.create('p1', { relation: 'SPOUSE', fullName: 'x', linkedPatientId: 'p9' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'LINKED_PATIENT_NOT_FOUND');
  });

  it('update: needs a field, checks the version, guards the write', async () => {
    expect(() => service.update('p1', 'r1', { version: 1 }, ADMIN_ACTOR)).toThrow('at least one field');
    prisma.relatedPerson.findFirst.mockResolvedValue(rp({ rowVersion: 4 }));
    await expectAppError(service.update('p1', 'r1', { version: 1, phone: null }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
    prisma.relatedPerson.findFirst.mockResolvedValue(rp());
    prisma.relatedPerson.updateMany.mockResolvedValue({ count: 1 });
    prisma.relatedPerson.findUniqueOrThrow.mockResolvedValue(rp({ rowVersion: 2, isConsentSignatory: true }));
    const out = await service.update('p1', 'r1', { version: 1, isConsentSignatory: true }, ADMIN_ACTOR);
    expect(out.isConsentSignatory).toBe(true);
    expect(prisma.relatedPerson.updateMany.mock.calls[0][0].where).toEqual({ id: 'r1', rowVersion: 1 });
  });
});
