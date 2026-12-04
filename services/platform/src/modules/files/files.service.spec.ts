import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
import { FileStorageService } from './file-storage.service';
import { detectType, FilesService } from './files.service';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(30, 1),
]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(30, 32)]);
const upload = (
  buffer: Buffer,
  name = 'x.bin',
  mimetype = 'application/octet-stream',
) => ({ originalname: name, mimetype, size: buffer.length, buffer });

describe('file type detection', () => {
  it('recognises the allowed types from their first bytes', () => {
    expect(detectType(PNG)?.mime).toBe('image/png');
    expect(detectType(PDF)?.mime).toBe('application/pdf');
    expect(
      detectType(
        Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20)]),
      )?.mime,
    ).toBe('image/jpeg');
    expect(
      detectType(Buffer.concat([Buffer.from('RIFF1234WEBP'), Buffer.alloc(10)]))
        ?.mime,
    ).toBe('image/webp');
    expect(
      detectType(Buffer.from('<html><script>alert(1)</script></html>')),
    ).toBeNull();
    expect(detectType(Buffer.from('%PDF'))).toBeNull(); // too short
  });
});

describe('FilesService', () => {
  let prisma: PrismaMock;
  let service: FilesService;
  let dir: string;
  let storage: FileStorageService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'platform-files-'));
    prisma = createPrismaMock();
    const config = configMock({ FILE_STORAGE_DIR: dir, FILE_MAX_MB: 1 });
    storage = new FileStorageService(config);
    service = new FilesService(
      prisma,
      idempotencyMock(prisma),
      storage,
      config,
    );
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each([
    ['no file', undefined, 'VALIDATION_FAILED', undefined],
    ['empty file', upload(Buffer.alloc(0)), 'BUSINESS_RULE', 'EMPTY_FILE'],
    [
      'too large',
      upload(Buffer.concat([PNG, Buffer.alloc(1024 * 1024)])),
      'BUSINESS_RULE',
      'FILE_TOO_LARGE',
    ],
    [
      'text pretending to be PNG',
      upload(
        Buffer.from('just some text, not an image at all'),
        'a.png',
        'image/png',
      ),
      'BUSINESS_RULE',
      'UNSUPPORTED_FILE_TYPE',
    ],
  ])('%s is refused', async (_n, file, code, reason) => {
    await expectAppError(
      service.upload(file, { source: 'UPLOAD' }, ADMIN_ACTOR, KEY),
      code,
      reason,
    );
    expect(prisma.fileObject.create).not.toHaveBeenCalled();
  });

  it('a signature must be an image', async () => {
    await expectAppError(
      service.upload(upload(PDF), { source: 'SIGNATURE' }, ADMIN_ACTOR, KEY),
      'BUSINESS_RULE',
      'UNSUPPORTED_FILE_TYPE',
    );
  });

  it('retention date must be in the future', async () => {
    await expectAppError(
      service.upload(
        upload(PNG),
        { source: 'SCAN', retentionUntil: '2020-01-01T00:00:00.000Z' },
        ADMIN_ACTOR,
        KEY,
      ),
      'BUSINESS_RULE',
      'INVALID_RETENTION',
    );
  });

  it('stores the bytes, uses the detected type and a safe name', async () => {
    prisma.fileObject.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'f1',
        createdAt: new Date(),
        retentionUntil: null,
        ...data,
      }),
    );
    const res = await service.upload(
      upload(PNG, '../../etc/passwd.png', 'text/plain'),
      { source: 'SIGNATURE' },
      ADMIN_ACTOR,
      KEY,
    );
    expect(res.mime).toBe('image/png');
    expect(res.originalName).toBe('passwd.png');
    const data = prisma.fileObject.create.mock.calls[0][0].data;
    expect(await readFile(join(dir, data.storagePath))).toEqual(PNG);
    expect(data.sha256).toBe(FileStorageService.sha256(PNG));
  });

  it('removes the written file when the database transaction fails', async () => {
    prisma.fileObject.create.mockRejectedValue(new Error('db down'));
    await expect(
      service.upload(upload(PNG), { source: 'SCAN' }, ADMIN_ACTOR, KEY),
    ).rejects.toThrow('db down');
    const { readdir } = await import('node:fs/promises');
    const years = await readdir(dir);
    const months = years.length ? await readdir(join(dir, years[0])) : [];
    const files = months.length
      ? await readdir(join(dir, years[0], months[0]))
      : [];
    expect(files).toHaveLength(0);
  });

  it('download detects a tampered file', async () => {
    const rel = await storage.save(PNG, 'png');
    prisma.fileObject.findUnique.mockResolvedValue({
      id: 'f1',
      storagePath: rel,
      sha256: FileStorageService.sha256(PNG),
    });
    await writeFile(join(dir, rel), Buffer.from('changed'));
    await expectAppError(
      service.download('f1', ADMIN_ACTOR),
      'INTERNAL',
      'FILE_INTEGRITY_FAILED',
    );
  });

  it('download of a missing file is reported, and of an unknown id is 404', async () => {
    prisma.fileObject.findUnique.mockResolvedValueOnce({
      id: 'f1',
      storagePath: '2026/12/missing.png',
      sha256: 'x',
    });
    await expectAppError(
      service.download('f1', ADMIN_ACTOR),
      'INTERNAL',
      'FILE_MISSING',
    );
    prisma.fileObject.findUnique.mockResolvedValueOnce(null);
    await expectAppError(service.download('nope', ADMIN_ACTOR), 'NOT_FOUND');
  });

  it('storage refuses paths that leave the storage folder', async () => {
    await expect(storage.read('../outside.txt', 'x')).rejects.toMatchObject({
      reason: 'FILE_PATH_INVALID',
    });
  });
});
