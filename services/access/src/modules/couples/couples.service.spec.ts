import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, KEY, type PrismaMock } from '../../../test/helpers/mocks';
import { CouplesService } from './couples.service';

const person = (sex: string, over: Record<string, unknown> = {}) => ({ id: 'x', status: 'ACTIVE', mergedIntoId: null, sex, ...over });
const couple = (over: Record<string, unknown> = {}) => ({
  id: 'c1', femalePatientId: 'f1', malePatientId: 'm1', marriageDate: new Date('2018-06-01'), infertilityYears: 3, status: 'ACTIVE',
  createdAt: new Date(), updatedAt: new Date(), rowVersion: 1, ...over,
});

describe('CouplesService', () => {
  let prisma: PrismaMock;
  let service: CouplesService;
  beforeEach(() => {
    prisma = createPrismaMock();
    service = new CouplesService(prisma, idempotencyMock(prisma));
    prisma.patient.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => (where.id === 'f1' ? person('FEMALE') : where.id === 'm1' ? person('MALE') : null));
    prisma.couple.findFirst.mockResolvedValue(null);
    prisma.couple.create.mockResolvedValue(couple());
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  it('creates a couple of a FEMALE wife and a MALE husband', async () => {
    const out = await service.create({ femalePatientId: 'f1', malePatientId: 'm1', marriageDate: '2018-06-01', infertilityYears: 3 }, ADMIN_ACTOR, KEY);
    expect(out.marriageDate).toBe('2018-06-01');
    expect(prisma.auditEvent.create).toHaveBeenCalledTimes(1);
  });

  it('refuses the same patient twice, wrong sexes, a future marriage date and an existing active pair', () => {
    expect(() => service.create({ femalePatientId: 'f1', malePatientId: 'f1' }, ADMIN_ACTOR, KEY)).toThrow();
    expect(() => service.create({ femalePatientId: 'f1', malePatientId: 'm1', marriageDate: '2999-01-01' }, ADMIN_ACTOR, KEY)).toThrow();
  });

  it('checks sexes and duplicates against the database', async () => {
    await expectAppError(service.create({ femalePatientId: 'm1', malePatientId: 'f1' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'PATIENT_SEX_MISMATCH');
    prisma.couple.findFirst.mockResolvedValue({ id: 'c0' });
    await expectAppError(service.create({ femalePatientId: 'f1', malePatientId: 'm1' }, ADMIN_ACTOR, KEY), 'CONFLICT', 'DUPLICATE');
  });

  it('update: guarded by version; reactivating is refused when another active couple exists', async () => {
    prisma.couple.findUnique.mockResolvedValue(couple({ status: 'INACTIVE' }));
    prisma.couple.findFirst.mockResolvedValue({ id: 'c2' });
    await expectAppError(service.update('c1', { version: 1, status: 'ACTIVE' }, ADMIN_ACTOR), 'CONFLICT', 'DUPLICATE');
    prisma.couple.findFirst.mockResolvedValue(null);
    prisma.couple.updateMany.mockResolvedValue({ count: 1 });
    prisma.couple.findUniqueOrThrow.mockResolvedValue(couple({ rowVersion: 2 }));
    const out = await service.update('c1', { version: 1, status: 'ACTIVE' }, ADMIN_ACTOR);
    expect(out.version).toBe(2);
    expect(() => service.update('c1', { version: 1 }, ADMIN_ACTOR)).toThrow('at least one field');
  });
});
