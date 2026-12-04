import {
  ADMIN_ACTOR,
  configMock,
  createPrismaMock,
  expectAppError,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { NotificationConfigService } from './notification-config.service';
import { NotificationsService } from './notifications.service';

const PATIENT = 'a98178fc-ad5b-4730-a795-a2c3b4e039a7';
const smsTemplate = {
  code: 'APPOINTMENT_REMINDER',
  channel: 'SMS',
  bodyAr: 'موعدك {{ time }}',
  bodyEn: null,
  params: ['time'],
  active: true,
};
const inAppTemplate = {
  code: 'ROOM_READY',
  channel: 'IN_APP',
  bodyAr: 'الغرفة {{ roomNo }}',
  bodyEn: 'Room {{ roomNo }}',
  params: ['roomNo'],
  active: true,
};
const baseSend = {
  templateCode: 'APPOINTMENT_REMINDER',
  recipientType: 'PATIENT' as const,
  recipientId: PATIENT,
  recipientAddress: '+201000000004',
  params: { time: '10:30' },
  requestedByService: 'outpatient',
};

function queued(over: Record<string, unknown> = {}) {
  return {
    id: 'n1',
    channel: 'SMS',
    recipientType: 'PATIENT',
    recipientId: PATIENT,
    recipientAddress: '+201000000004',
    templateCode: 'APPOINTMENT_REMINDER',
    locale: 'AR',
    params: { time: '10:30' },
    scheduledFor: new Date(),
    status: 'QUEUED',
    attempts: 0,
    sentAt: null,
    lastError: null,
    requestedByService: 'outpatient',
    requestedBy: 'u',
    createdAt: new Date(),
    template: { bodyAr: 'موعدك {{ time }}', bodyEn: null },
    deliveryAttempts: [],
    ...over,
  };
}

describe('NotificationsService.send', () => {
  let prisma: PrismaMock;
  let service: NotificationsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new NotificationsService(
      prisma,
      idempotencyMock(prisma),
      configMock(),
    );
    prisma.notification.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => queued(data),
    );
  });

  it.each([
    [null, 'TEMPLATE_NOT_FOUND'],
    [{ ...smsTemplate, active: false }, 'TEMPLATE_INACTIVE'],
  ])('template problems: %s', async (tpl, reason) => {
    prisma.notificationTemplate.findUnique.mockResolvedValue(tpl);
    await expectAppError(
      service.send(baseSend, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      reason,
    );
  });

  it('English requested but the template has no English text', async () => {
    prisma.notificationTemplate.findUnique.mockResolvedValue(smsTemplate);
    await expectAppError(
      service.send({ ...baseSend, locale: 'EN' }, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'LOCALE_NOT_AVAILABLE',
    );
  });

  it('SMS needs a phone and, for a patient, consent', async () => {
    prisma.notificationTemplate.findUnique.mockResolvedValue(smsTemplate);
    await expectAppError(
      service.send(
        { ...baseSend, recipientAddress: undefined },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'ADDRESS_REQUIRED',
    );
    prisma.optIn.findUnique.mockResolvedValue({ optedIn: false });
    await expectAppError(
      service.send(baseSend, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'NO_OPT_IN',
    );
  });

  it('in-app goes to staff or users that exist, never to patients', async () => {
    prisma.notificationTemplate.findUnique.mockResolvedValue(inAppTemplate);
    const dto = {
      ...baseSend,
      templateCode: 'ROOM_READY',
      params: { roomNo: '101' },
    };
    await expectAppError(
      service.send(dto, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'INVALID_RECIPIENT',
    );
    prisma.userAccount.count.mockResolvedValue(0);
    await expectAppError(
      service.send({ ...dto, recipientType: 'USER' }, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'UNKNOWN_RECIPIENT',
    );
    prisma.userAccount.count.mockResolvedValue(1);
    const res = await service.send(
      { ...dto, recipientType: 'USER' },
      ADMIN_ACTOR,
      KEY,
    );
    expect(res.channel).toBe('IN_APP');
    expect(
      prisma.notification.create.mock.calls[0][0].data.recipientAddress,
    ).toBeNull();
  });

  it('refuses scheduling more than 90 days ahead', async () => {
    await expectAppError(
      service.send(
        {
          ...baseSend,
          scheduledFor: new Date(Date.now() + 91 * 86_400_000).toISOString(),
        },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'SCHEDULE_TOO_FAR',
    );
  });

  it('queues with the template channel and string params', async () => {
    prisma.notificationTemplate.findUnique.mockResolvedValue(smsTemplate);
    prisma.optIn.findUnique.mockResolvedValue({ optedIn: true });
    const res = await service.send(
      { ...baseSend, params: { time: 1030 } },
      ADMIN_ACTOR,
      KEY,
    );
    expect(res.status).toBe('QUEUED');
    expect(prisma.notification.create.mock.calls[0][0].data).toMatchObject({
      channel: 'SMS',
      params: { time: '1030' },
    });
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'NOTIFICATION_QUEUED',
        patientId: PATIENT,
      }),
    });
  });

  it('cancel only works on QUEUED', async () => {
    prisma.notification.findUnique.mockResolvedValue({
      id: 'n1',
      status: 'SENT',
    });
    await expectAppError(
      service.cancel('n1', ADMIN_ACTOR),
      'BUSINESS_RULE',
      'INVALID_STATE',
    );
  });
});

describe('NotificationsService.dispatch', () => {
  let prisma: PrismaMock;
  let service: NotificationsService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new NotificationsService(
      prisma,
      idempotencyMock(prisma),
      configMock({ NOTIFICATION_MAX_ATTEMPTS: 3 }),
    );
    prisma.notification.findMany.mockResolvedValue([{ id: 'n1' }]);
    prisma.notification.updateMany.mockResolvedValue({ count: 1 });
  });

  it('sends through an enabled LOG channel and writes NotificationSent', async () => {
    prisma.notification.findUnique.mockResolvedValue(queued());
    prisma.channelConfig.findUnique.mockResolvedValue({
      channel: 'SMS',
      enabled: true,
      provider: 'LOG',
    });
    prisma.optIn.findUnique.mockResolvedValue({ optedIn: true });
    const res = await service.dispatch(10, ADMIN_ACTOR);
    expect(res).toEqual({ processed: 1, sent: 1, failed: 0, retrying: 0 });
    expect(prisma.deliveryAttempt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ attemptNo: 1, outcome: 'DELIVERED' }),
    });
    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'n1' },
      data: expect.objectContaining({ status: 'SENT' }),
    });
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'NotificationSent' }),
    });
  });

  it('disabled channel: retries later until the last attempt, then FAILED', async () => {
    prisma.channelConfig.findUnique.mockResolvedValue({
      channel: 'SMS',
      enabled: false,
      provider: 'LOG',
    });
    prisma.notification.findUnique.mockResolvedValue(queued({ attempts: 0 }));
    expect(await service.dispatch(10, ADMIN_ACTOR)).toMatchObject({
      retrying: 1,
    });
    expect(prisma.notification.update).toHaveBeenLastCalledWith({
      where: { id: 'n1' },
      data: { lastError: 'CHANNEL_DISABLED', scheduledFor: expect.any(Date) },
    });

    prisma.notification.findUnique.mockResolvedValue(queued({ attempts: 2 }));
    expect(await service.dispatch(10, ADMIN_ACTOR)).toMatchObject({
      failed: 1,
    });
    expect(prisma.notification.update).toHaveBeenLastCalledWith({
      where: { id: 'n1' },
      data: { status: 'FAILED', lastError: 'CHANNEL_DISABLED' },
    });
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'NotificationFailed' }),
    });
  });

  it('consent withdrawn after queueing: fails at once, no retry', async () => {
    prisma.notification.findUnique.mockResolvedValue(queued());
    prisma.channelConfig.findUnique.mockResolvedValue({
      channel: 'SMS',
      enabled: true,
      provider: 'LOG',
    });
    prisma.optIn.findUnique.mockResolvedValue({ optedIn: false });
    expect(await service.dispatch(10, ADMIN_ACTOR)).toMatchObject({
      failed: 1,
      retrying: 0,
    });
  });

  it('skips a notification another dispatcher already claimed', async () => {
    prisma.notification.findUnique.mockResolvedValue(queued());
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    expect(await service.dispatch(10, ADMIN_ACTOR)).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      retrying: 0,
    });
    expect(prisma.deliveryAttempt.create).not.toHaveBeenCalled();
  });
});

describe('NotificationConfigService', () => {
  let prisma: PrismaMock;
  let service: NotificationConfigService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new NotificationConfigService(prisma, idempotencyMock(prisma));
  });

  it('refuses providers that are not implemented and secrets in settings', async () => {
    await expectAppError(
      service.upsertChannel(
        'SMS',
        { enabled: true, provider: 'TWILIO' },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'UNSUPPORTED_PROVIDER',
    );
    await expectAppError(
      service.upsertChannel(
        'SMS',
        { enabled: true, provider: 'LOG', settings: { authToken: 'x' } },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'SECRET_NOT_ALLOWED',
    );
  });

  it('changing an existing channel needs its version', async () => {
    prisma.channelConfig.findUnique.mockResolvedValue({
      channel: 'SMS',
      rowVersion: 2,
    });
    await expectAppError(
      service.upsertChannel(
        'SMS',
        { enabled: false, provider: 'LOG' },
        ADMIN_ACTOR,
      ),
      'VALIDATION_FAILED',
    );
    await expectAppError(
      service.upsertChannel(
        'SMS',
        { enabled: false, provider: 'LOG', version: 1 },
        ADMIN_ACTOR,
      ),
      'CONFLICT',
      'VERSION_STALE',
    );
  });

  it('consent is for SMS and WhatsApp only, and is upserted per patient and channel', async () => {
    await expectAppError(
      service.upsertOptIn(
        { patientId: PATIENT, channel: 'IN_APP', optedIn: true },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'INVALID_CHANNEL',
    );
    prisma.optIn.findUnique.mockResolvedValue({ id: 'o1', source: 'FORM' });
    prisma.optIn.update.mockResolvedValue({
      id: 'o1',
      patientId: PATIENT,
      channel: 'SMS',
      optedIn: false,
      source: 'FORM',
      recordedBy: 'u',
      updatedAt: new Date(),
      rowVersion: 2,
    });
    const res = await service.upsertOptIn(
      { patientId: PATIENT, channel: 'SMS', optedIn: false },
      ADMIN_ACTOR,
    );
    expect(res.optedIn).toBe(false);
    expect(prisma.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'OPT_OUT_RECORDED',
        patientId: PATIENT,
      }),
    });
  });

  it('template updates are re-validated against the stored channel', async () => {
    prisma.notificationTemplate.findUnique.mockResolvedValue({
      ...smsTemplate,
      rowVersion: 1,
    });
    await expectAppError(
      service.updateTemplate(
        'APPOINTMENT_REMINDER',
        { bodyAr: 'تشخيص {{ diagnosis }}', params: ['diagnosis'], version: 1 },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'SENSITIVE_PARAM',
    );
  });
});
