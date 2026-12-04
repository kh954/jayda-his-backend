import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ADMIN_ACTOR,
  configMock,
  createPrismaMock,
  expectAppError,
  idempotencyMock,
  KEY,
  type PrismaMock,
} from '../../../test/helpers/mocks';
import { FileStorageService } from '../files/file-storage.service';
import { DocumentsService } from './documents.service';

const SUBJECT = '3c7d704c-fcfd-4dfb-901d-b6c633c683fc';
const template = {
  id: 't2',
  code: 'ADMISSION_PERMIT',
  version: 2,
  locale: 'AR',
  paperSize: 'A5',
  body: '<p>{{ patientName }} - {{ room }}</p>',
  active: true,
  createdAt: new Date(),
  rowVersion: 1,
};

describe('DocumentsService', () => {
  let prisma: PrismaMock;
  let service: DocumentsService;
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'platform-docs-'));
    prisma = createPrismaMock();
    service = new DocumentsService(
      prisma,
      idempotencyMock(prisma),
      new FileStorageService(configMock({ FILE_STORAGE_DIR: dir })),
    );
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('a new body for an existing code becomes the next version', async () => {
    prisma.documentTemplate.findFirst.mockResolvedValue({ version: 4 });
    prisma.documentTemplate.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...template,
        ...data,
      }),
    );
    const res = await service.createTemplate(
      {
        code: 'ADMISSION_PERMIT',
        locale: 'AR',
        paperSize: 'A5',
        body: '<p>{{ x }}</p>',
      },
      ADMIN_ACTOR,
      KEY,
    );
    expect(res.templateVersion).toBe(5);
    expect(res.placeholders).toEqual(['x']);
  });

  it('refuses unsafe templates before touching the database', async () => {
    await expectAppError(
      service.createTemplate(
        {
          code: 'X_Y',
          locale: 'AR',
          paperSize: 'A4',
          body: '<script>1</script>',
        },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'UNSAFE_TEMPLATE',
    );
    expect(prisma.documentTemplate.create).not.toHaveBeenCalled();
  });

  it('renders the newest ACTIVE version with escaped data, stores the page and writes DocumentRendered', async () => {
    prisma.documentTemplate.findFirst.mockResolvedValue(template);
    prisma.fileObject.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'f1',
        ...data,
      }),
    );
    prisma.renderedDocument.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'd1',
        createdAt: new Date(),
        printCount: 0,
        file: { mime: 'text/html' },
        ...data,
      }),
    );

    const res = await service.render(
      {
        templateCode: 'ADMISSION_PERMIT',
        subjectType: 'stay',
        subjectId: SUBJECT,
        data: { patientName: '<b>x</b>', room: 101 },
      },
      ADMIN_ACTOR,
      KEY,
    );

    expect(prisma.documentTemplate.findFirst).toHaveBeenCalledWith({
      where: { code: 'ADMISSION_PERMIT', locale: 'AR', active: true },
      orderBy: { version: 'desc' },
    });
    expect(res.templateVersion).toBe(2);
    const file = prisma.fileObject.create.mock.calls[0][0].data;
    const html = await readFile(join(dir, file.storagePath), 'utf8');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt; - 101');
    expect(html).toContain('dir="rtl"');
    expect(file.sha256).toBe(res.contentHash);
    expect(prisma.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'DocumentRendered' }),
    });
    const audit = prisma.auditEvent.create.mock.calls[0][0].data;
    expect(JSON.stringify(audit)).not.toContain('<b>x</b>'); // patient data is not stored in the audit row
  });

  it('no active template: 422 TEMPLATE_NOT_FOUND', async () => {
    prisma.documentTemplate.findFirst.mockResolvedValue(null);
    await expectAppError(
      service.render(
        {
          templateCode: 'NOPE',
          subjectType: 'stay',
          subjectId: SUBJECT,
          data: {},
        },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'TEMPLATE_NOT_FOUND',
    );
  });

  it('missing data: 422 and no file is left behind', async () => {
    prisma.documentTemplate.findFirst.mockResolvedValue(template);
    await expectAppError(
      service.render(
        {
          templateCode: 'ADMISSION_PERMIT',
          subjectType: 'stay',
          subjectId: SUBJECT,
          data: { room: 1 },
        },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'MISSING_TEMPLATE_DATA',
    );
    expect(prisma.fileObject.create).not.toHaveBeenCalled();
  });

  it('the first print job is not a reprint, the next ones are', async () => {
    prisma.renderedDocument.findUnique.mockResolvedValue({ id: 'd1' });
    prisma.renderedDocument.update
      .mockResolvedValueOnce({ printCount: 1 })
      .mockResolvedValueOnce({ printCount: 2 });
    prisma.printJob.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'j',
        status: 'QUEUED',
        createdAt: new Date(),
        completedAt: null,
        failureReason: null,
        ...data,
      }),
    );
    expect(
      (await service.createPrintJob('d1', { printer: 'P1' }, ADMIN_ACTOR, KEY))
        .reprint,
    ).toBe(false);
    expect(
      (
        await service.createPrintJob(
          'd1',
          { printer: 'P1', copies: 2 },
          ADMIN_ACTOR,
          KEY,
        )
      ).reprint,
    ).toBe(true);
    expect(prisma.auditEvent.create.mock.calls[1][0].data.action).toBe(
      'DOCUMENT_REPRINT_REQUESTED',
    );
  });

  it('print job status changes only from QUEUED', async () => {
    prisma.printJob.findUnique.mockResolvedValue({
      id: 'j',
      status: 'PRINTED',
    });
    await expectAppError(
      service.updatePrintJobStatus(
        'j',
        { status: 'FAILED', failureReason: 'jam' },
        ADMIN_ACTOR,
      ),
      'BUSINESS_RULE',
      'INVALID_STATE',
    );
  });
});
