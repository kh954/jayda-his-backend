import {
  ADMIN_ACTOR,
  createPrismaMock,
  expectAppError,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  let prisma: PrismaMock;
  let service: SettingsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new SettingsService(prisma, idempotencyMock(prisma));
  });

  it('validates the key and the value size', async () => {
    await expectAppError(
      service.upsert('Bad-Key', { value: 1 }, ADMIN_ACTOR),
      'VALIDATION_FAILED',
    );
    await expectAppError(
      service.upsert('a.b', { value: 'x'.repeat(10_001) }, ADMIN_ACTOR),
      'BUSINESS_RULE',
      'VALUE_TOO_LARGE',
    );
  });

  it('creates a new key without a version', async () => {
    prisma.hospitalSetting.findUnique.mockResolvedValue(null);
    prisma.hospitalSetting.create.mockResolvedValue({
      key: 'a.b',
      value: 1,
      description: null,
      updatedBy: 'u',
      updatedAt: new Date(),
      rowVersion: 1,
    });
    expect(
      (await service.upsert('a.b', { value: 1 }, ADMIN_ACTOR)).version,
    ).toBe(1);
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'SETTING_CREATED' }),
    });
  });

  it('an existing key needs the current version', async () => {
    prisma.hospitalSetting.findUnique.mockResolvedValue({
      key: 'a.b',
      value: 1,
      rowVersion: 3,
    });
    await expectAppError(
      service.upsert('a.b', { value: 2 }, ADMIN_ACTOR),
      'VALIDATION_FAILED',
    );
    await expectAppError(
      service.upsert('a.b', { value: 2, version: 2 }, ADMIN_ACTOR),
      'CONFLICT',
      'VERSION_STALE',
    );
  });

  it('reference codes are stored in upper case and unique per system', async () => {
    prisma.referenceCode.findUnique.mockResolvedValue({ id: 'r1' });
    await expectAppError(
      service.createCode(
        { system: 'ICD10', code: 'o82', nameAr: 'قيصرية' },
        ADMIN_ACTOR,
        KEY,
      ),
      'CONFLICT',
      'DUPLICATE',
    );
    expect(prisma.referenceCode.findUnique).toHaveBeenCalledWith({
      where: { system_code: { system: 'ICD10', code: 'O82' } },
    });
  });

  it('reference code nameAr cannot be cleared', async () => {
    await expectAppError(
      service.updateCode(
        'r1',
        { nameAr: null as unknown as string, version: 1 },
        ADMIN_ACTOR,
      ),
      'VALIDATION_FAILED',
    );
  });
});
