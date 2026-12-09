import { ADMIN_ACTOR, createPrismaMock, expectAppError, type PrismaMock } from '../../../test/helpers/mocks';
import { BedStatusService } from '../core/bed-status.service';
import { BedBoardService } from './bed-board.service';

const bedRow = (over: Record<string, unknown> = {}) => ({ id: 'b1', roomId: 'r1', code: 'A', currentStatus: 'VACANT', rowVersion: 1, createdAt: new Date(), updatedAt: new Date(), ...over });

describe('BedBoardService', () => {
  let prisma: PrismaMock;
  let service: BedBoardService;
  beforeEach(() => {
    prisma = createPrismaMock();
    service = new BedBoardService(prisma, new BedStatusService());
    prisma.auditEvent.findFirst.mockResolvedValue(null);
  });

  describe('changeStatus', () => {
    it('applies an allowed manual change, records the event and audits it', async () => {
      prisma.bed.findUnique.mockResolvedValue(bedRow());
      prisma.bed.updateMany.mockResolvedValue({ count: 1 });
      prisma.bed.findUniqueOrThrow.mockResolvedValue(bedRow({ currentStatus: 'BLOCKED', rowVersion: 2 }));
      const out = await service.changeStatus('b1', { version: 1, status: 'BLOCKED' }, ADMIN_ACTOR);
      expect(out.status).toBe('BLOCKED');
      expect(prisma.bedStatusEvent.create).toHaveBeenCalledTimes(1);
      expect(prisma.auditEvent.create.mock.calls[0][0].data.action).toBe('BED_STATUS_CHANGED');
    });

    it('refuses a forbidden transition, a stale version and an unknown bed', async () => {
      prisma.bed.findUnique.mockResolvedValue(bedRow({ currentStatus: 'OCCUPIED' }));
      await expect(service.changeStatus('b1', { version: 1, status: 'VACANT' }, ADMIN_ACTOR)).rejects.toBeDefined();
      prisma.bed.findUnique.mockResolvedValue(bedRow({ rowVersion: 4 }));
      await expectAppError(service.changeStatus('b1', { version: 1, status: 'BLOCKED' }, ADMIN_ACTOR), 'CONFLICT', 'VERSION_STALE');
      prisma.bed.findUnique.mockResolvedValue(null);
      await expectAppError(service.changeStatus('b1', { version: 1, status: 'BLOCKED' }, ADMIN_ACTOR), 'NOT_FOUND');
    });
  });

  it('history: unknown bed is 404', async () => {
    prisma.bed.findUnique.mockResolvedValue(null);
    await expectAppError(service.history('nope'), 'NOT_FOUND');
  });
});
