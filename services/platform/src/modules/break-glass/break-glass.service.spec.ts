import {
  ADMIN_ACTOR,
  configMock,
  createPrismaMock,
  expectAppError,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { PERM } from '../../common/permissions';
import { BreakGlassService } from './break-glass.service';

const PATIENT = '647134ff-e67a-47cc-b7f6-68283137ed80';
const reason = 'Emergency C-section, attending doctor not reachable';
const grant = (over: Record<string, unknown> = {}) => ({
  id: 'g1',
  userId: 'someone-else',
  patientId: PATIENT,
  reason,
  grantedAt: new Date(),
  expiresAt: new Date(Date.now() + 3_600_000),
  reviewedBy: null,
  reviewedAt: null,
  reviewNote: null,
  rowVersion: 1,
  user: { username: 'dr.sara' },
  ...over,
});

describe('BreakGlassService', () => {
  let prisma: PrismaMock;
  let service: BreakGlassService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new BreakGlassService(
      prisma,
      idempotencyMock(prisma),
      configMock({ BREAK_GLASS_MAX_MINUTES: 240 }),
    );
  });

  it('refuses a duration above the configured maximum', async () => {
    await expectAppError(
      service.create(
        { patientId: PATIENT, reason, durationMinutes: 241 },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'DURATION_TOO_LONG',
    );
  });

  it('refuses a token that is not a user of this hospital', async () => {
    prisma.userAccount.findUnique.mockResolvedValue(null);
    await expectAppError(
      service.create(
        { patientId: PATIENT, reason, durationMinutes: 60 },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'UNKNOWN_USER',
    );
  });

  it('one active grant per user and patient', async () => {
    prisma.userAccount.findUnique.mockResolvedValue({
      id: ADMIN_ACTOR.userId,
      status: 'ACTIVE',
    });
    prisma.breakGlassGrant.findFirst.mockResolvedValue({
      id: 'g0',
      expiresAt: new Date(Date.now() + 1000),
    });
    await expectAppError(
      service.create(
        { patientId: PATIENT, reason, durationMinutes: 60 },
        ADMIN_ACTOR,
        KEY,
      ),
      'CONFLICT',
      'DUPLICATE',
    );
  });

  it('grants for the requested minutes, audits with the patient id and writes BreakGlassGranted', async () => {
    prisma.userAccount.findUnique.mockResolvedValue({
      id: ADMIN_ACTOR.userId,
      status: 'ACTIVE',
    });
    prisma.breakGlassGrant.findFirst.mockResolvedValue(null);
    prisma.breakGlassGrant.create.mockImplementation(
      async ({ data }: { data: { expiresAt: Date; grantedAt: Date } }) =>
        grant({ ...data, userId: ADMIN_ACTOR.userId }),
    );
    const res = await service.create(
      { patientId: PATIENT, reason, durationMinutes: 30 },
      ADMIN_ACTOR,
      KEY,
    );
    const data = prisma.breakGlassGrant.create.mock.calls[0][0].data;
    expect(data.expiresAt.getTime() - data.grantedAt.getTime()).toBe(
      30 * 60_000,
    );
    expect(res.active).toBe(true);
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'BREAK_GLASS_GRANTED',
        patientId: PATIENT,
      }),
    });
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'BreakGlassGranted' }),
    });
  });

  it('check answers granted=false when nothing is active', async () => {
    prisma.breakGlassGrant.findFirst.mockResolvedValue(null);
    await expect(service.check('u', PATIENT)).resolves.toEqual({
      granted: false,
      grantId: null,
      expiresAt: null,
    });
  });

  it('review: not your own, and only once', async () => {
    prisma.breakGlassGrant.findUnique.mockResolvedValueOnce(
      grant({ userId: ADMIN_ACTOR.userId }),
    );
    await expectAppError(
      service.review('g1', { note: 'ok', version: 1 }, ADMIN_ACTOR),
      'BUSINESS_RULE',
      'SELF_ACTION_NOT_ALLOWED',
    );
    prisma.breakGlassGrant.findUnique.mockResolvedValueOnce(
      grant({ reviewedAt: new Date() }),
    );
    await expectAppError(
      service.review('g1', { note: 'ok', version: 1 }, ADMIN_ACTOR),
      'BUSINESS_RULE',
      'INVALID_STATE',
    );
  });

  it('end: only the holder or a reviewer, and not after expiry', async () => {
    const doctor = {
      ...ADMIN_ACTOR,
      userId: 'doctor',
      permissions: [PERM.breakGlassRequest],
    };
    prisma.breakGlassGrant.findUnique.mockResolvedValueOnce(grant());
    await expectAppError(service.end('g1', 1, doctor), 'FORBIDDEN');

    const reviewer = { ...ADMIN_ACTOR, permissions: [PERM.breakGlassReview] };
    prisma.breakGlassGrant.findUnique.mockResolvedValueOnce(
      grant({ expiresAt: new Date(Date.now() - 1000) }),
    );
    await expectAppError(
      service.end('g1', 1, reviewer),
      'BUSINESS_RULE',
      'INVALID_STATE',
    );

    prisma.breakGlassGrant.findUnique.mockResolvedValueOnce(grant());
    prisma.breakGlassGrant.updateMany.mockResolvedValue({ count: 1 });
    prisma.breakGlassGrant.findUniqueOrThrow.mockResolvedValue(
      grant({ expiresAt: new Date(Date.now() - 1) }),
    );
    const res = await service.end('g1', 1, reviewer);
    expect(res.active).toBe(false);
  });
});
