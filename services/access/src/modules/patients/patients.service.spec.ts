import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, KEY, type PrismaMock } from '../../../test/helpers/mocks';
import { PatientsService } from './patients.service';

const VALID_ID = '29203150100123'; // born 1992-03-15, 13th digit 2 = female

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'p1', mrn: 'MRN-000001', fullNameAr: 'سارة', fullNameEn: null, nationalId: VALID_ID, birthDate: new Date('1992-03-15'), sex: 'FEMALE',
    nationality: null, religion: null, maritalStatus: null, bloodGroup: null, phone: null, whatsapp: null, email: null, address: null,
    governorate: null, occupation: null, referralSource: null, status: 'ACTIVE', mergedIntoId: null,
    createdAt: new Date('2026-12-05T10:00:00Z'), updatedAt: new Date('2026-12-05T10:00:00Z'), rowVersion: 1, ...over,
  };
}

describe('PatientsService', () => {
  let prisma: PrismaMock;
  let service: PatientsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new PatientsService(prisma, idempotencyMock(prisma));
    prisma.patient.findUnique.mockResolvedValue(null);
    prisma.patient.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  describe('create', () => {
    it('derives birth date and sex from the national id and writes audit + PatientRegistered in the same transaction', async () => {
      const out = await service.create({ fullNameAr: 'سارة', nationalId: VALID_ID }, ADMIN_ACTOR, KEY);
      expect(out.sex).toBe('FEMALE');
      expect(out.birthDate).toBe('1992-03-15');
      expect(prisma.auditEvent.create).toHaveBeenCalledTimes(1);
      expect(prisma.outboxEvent.create.mock.calls[0][0].data.eventType).toBe('PatientRegistered');
    });

    it('rejects a sex that contradicts the national id (422 NATIONAL_ID_MISMATCH)', async () => {
      await expectAppError(service.create({ fullNameAr: 'x', nationalId: VALID_ID, sex: 'MALE' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'NATIONAL_ID_MISMATCH');
      expect(prisma.patient.create).not.toHaveBeenCalled();
    });

    it('rejects a birth date that contradicts the national id', async () => {
      await expectAppError(service.create({ fullNameAr: 'x', nationalId: VALID_ID, birthDate: '1990-01-01' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'NATIONAL_ID_MISMATCH');
    });

    it('rejects an impossible national id (422 INVALID_NATIONAL_ID)', async () => {
      await expectAppError(service.create({ fullNameAr: 'x', nationalId: '12345678901234' }, ADMIN_ACTOR, KEY), 'BUSINESS_RULE', 'INVALID_NATIONAL_ID');
    });

    it('needs sex when there is no national id (400)', async () => {
      await expectAppError(service.create({ fullNameAr: 'x' }, ADMIN_ACTOR, KEY), 'VALIDATION_FAILED');
    });

    it('rejects a birth date that is not a real date or is in the future (400)', async () => {
      await expectAppError(service.create({ fullNameAr: 'x', sex: 'MALE', birthDate: '2000-02-30' }, ADMIN_ACTOR, KEY), 'VALIDATION_FAILED');
      await expectAppError(service.create({ fullNameAr: 'x', sex: 'MALE', birthDate: '2999-01-01' }, ADMIN_ACTOR, KEY), 'VALIDATION_FAILED');
    });

    it('answers 409 DUPLICATE for an existing national id', async () => {
      prisma.patient.findUnique.mockResolvedValue({ id: 'other' });
      await expectAppError(service.create({ fullNameAr: 'x', nationalId: VALID_ID }, ADMIN_ACTOR, KEY), 'CONFLICT', 'DUPLICATE');
    });

    it('needs the Idempotency-Key (400)', async () => {
      await expectAppError(service.create({ fullNameAr: 'x', sex: 'MALE' }, ADMIN_ACTOR, undefined), 'VALIDATION_FAILED');
    });
  });

  describe('update', () => {
    beforeEach(() => {
      prisma.patient.updateMany.mockResolvedValue({ count: 1 });
      prisma.patient.findUniqueOrThrow.mockResolvedValue(row({ rowVersion: 2, email: 'a@b.com' }));
    });

    it('updates with a guarded where (id + version) and increments the version', async () => {
      prisma.patient.findUnique.mockResolvedValue(row());
      const out = await service.update('p1', { version: 1, email: 'a@b.com' }, ADMIN_ACTOR);
      expect(out.version).toBe(2);
      expect(prisma.patient.updateMany.mock.calls[0][0]).toEqual({ where: { id: 'p1', rowVersion: 1 }, data: { email: 'a@b.com', rowVersion: { increment: 1 } } });
      expect(prisma.auditEvent.create.mock.calls[0][0].data.action).toBe('PATIENT_UPDATED');
    });

    it('answers 409 VERSION_STALE when the version is old', async () => {
      prisma.patient.findUnique.mockResolvedValue(row({ rowVersion: 3 }));
      await expectAppError(service.update('p1', { version: 1, email: 'a@b.com' }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
    });

    it('answers 409 when another request wins the race (0 rows updated)', async () => {
      prisma.patient.findUnique.mockResolvedValue(row());
      prisma.patient.updateMany.mockResolvedValue({ count: 0 });
      await expectAppError(service.update('p1', { version: 1, email: 'a@b.com' }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
    });

    it('refuses an empty patch, a merged patient and an unknown patient', async () => {
      await expectAppError(service.update('p1', { version: 1 }, ADMIN_ACTOR), 'BUSINESS_RULE', 'NOTHING_TO_UPDATE');
      prisma.patient.findUnique.mockResolvedValue(row({ status: 'MERGED', mergedIntoId: 'p2' }));
      await expectAppError(service.update('p1', { version: 1, email: 'a@b.com' }, ADMIN_ACTOR), 'BUSINESS_RULE', 'INVALID_STATE');
      prisma.patient.findUnique.mockResolvedValue(null);
      await expectAppError(service.update('p1', { version: 1, email: 'a@b.com' }, ADMIN_ACTOR), 'NOT_FOUND');
    });
  });

  describe('read', () => {
    it('getOne answers 404 for an unknown id', async () => {
      await expectAppError(service.getOne('nope'), 'NOT_FOUND');
    });

    it('search hides MERGED patients unless a status is asked for', async () => {
      prisma.patient.findMany.mockResolvedValue([row()]);
      prisma.patient.count.mockResolvedValue(1);
      await service.search({ page: 1, pageSize: 20 });
      expect(prisma.patient.findMany.mock.calls[0][0].where.status).toEqual({ not: 'MERGED' });
      await service.search({ page: 1, pageSize: 20, status: 'MERGED' });
      expect(prisma.patient.findMany.mock.calls[1][0].where.status).toBe('MERGED');
    });

    it('search filters by identifier and adds the id tie-breaker to the sort', async () => {
      prisma.patient.findMany.mockResolvedValue([]);
      prisma.patient.count.mockResolvedValue(0);
      await service.search({ page: 2, pageSize: 5, identifier: 'PF-1', sort: '-mrn' });
      const args = prisma.patient.findMany.mock.calls[0][0];
      expect(args.where.identifiers).toEqual({ some: { value: 'PF-1' } });
      expect(args.orderBy).toEqual([{ mrn: 'desc' }, { id: 'asc' }]);
      expect(args.skip).toBe(5);
      expect(args.take).toBe(5);
    });

    it('search rejects a sort field that is not allowed (400)', async () => {
      await expectAppError(service.search({ page: 1, pageSize: 5, sort: 'password' }), 'VALIDATION_FAILED');
    });
  });
});
