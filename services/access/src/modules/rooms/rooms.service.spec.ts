import { ADMIN_ACTOR, createPrismaMock, expectAppError, idempotencyMock, KEY, type PrismaMock } from '../../../test/helpers/mocks';
import { RoomsService } from './rooms.service';

const roomRow = (over: Record<string, unknown> = {}) => ({
  id: 'r1', code: '101', floor: 1, unit: 'WARD', roomTypeId: 't1', roomType: { name: 'Ward' }, beds: [], createdAt: new Date(), updatedAt: new Date(), rowVersion: 1, ...over,
});

describe('RoomsService', () => {
  let prisma: PrismaMock;
  let service: RoomsService;
  beforeEach(() => {
    prisma = createPrismaMock();
    service = new RoomsService(prisma, idempotencyMock(prisma));
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  it('creates a room; a duplicate code is 409 and an unknown room type is 404', async () => {
    prisma.roomType.findUnique.mockResolvedValue({ id: 't1' });
    prisma.room.findUnique.mockResolvedValue(null);
    prisma.room.create.mockResolvedValue(roomRow());
    expect((await service.createRoom({ code: '101', roomTypeId: 't1', unit: 'WARD' }, ADMIN_ACTOR, KEY)).roomTypeName).toBe('Ward');
    prisma.room.findUnique.mockResolvedValue({ id: 'other' });
    await expectAppError(service.createRoom({ code: '101', roomTypeId: 't1', unit: 'WARD' }, ADMIN_ACTOR, KEY), 'CONFLICT', 'DUPLICATE');
    prisma.roomType.findUnique.mockResolvedValue(null);
    await expectAppError(service.createRoom({ code: '102', roomTypeId: 'tx', unit: 'WARD' }, ADMIN_ACTOR, KEY), 'NOT_FOUND');
  });

  it('a new bed starts VACANT with its first status event', async () => {
    prisma.room.findUnique.mockResolvedValue({ id: 'r1' });
    prisma.bed.findUnique.mockResolvedValue(null);
    prisma.bed.create.mockResolvedValue({ id: 'b1', roomId: 'r1', code: 'A', currentStatus: 'VACANT', createdAt: new Date(), updatedAt: new Date(), rowVersion: 1 });
    const out = await service.createBed('r1', { code: 'A' }, ADMIN_ACTOR, KEY);
    expect(out.status).toBe('VACANT');
    expect(prisma.bedStatusEvent.create.mock.calls[0][0].data).toMatchObject({ bedId: 'b1', status: 'VACANT' });
  });

  it('duplicate bed code in a room is 409; updating a room needs a field and the right version', async () => {
    prisma.room.findUnique.mockResolvedValue({ id: 'r1' });
    prisma.bed.findUnique.mockResolvedValue({ id: 'b0' });
    await expectAppError(service.createBed('r1', { code: 'A' }, ADMIN_ACTOR, KEY), 'CONFLICT', 'DUPLICATE');
    expect(() => service.updateRoom('r1', { version: 1 }, ADMIN_ACTOR)).toThrow('at least one field');
    prisma.room.findUnique.mockResolvedValue(roomRow({ rowVersion: 3 }));
    await expectAppError(service.updateRoom('r1', { version: 1, floor: 2 }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
  });
});
