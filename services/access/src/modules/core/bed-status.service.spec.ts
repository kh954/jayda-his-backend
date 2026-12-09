import { createPrismaMock, expectAppError } from '../../../test/helpers/mocks';
import { BedStatusService } from './bed-status.service';

describe('BedStatusService', () => {
  const svc = new BedStatusService();

  it('set updates the bed with a guarded where and appends an event', async () => {
    const prisma = createPrismaMock();
    prisma.bed.updateMany.mockResolvedValue({ count: 1 });
    await svc.set(prisma as never, { id: 'b1', rowVersion: 3 }, 'CLEANING', 'u1');
    expect(prisma.bed.updateMany.mock.calls[0][0].where).toEqual({ id: 'b1', rowVersion: 3 });
    expect(prisma.bedStatusEvent.create.mock.calls[0][0].data).toEqual({ bedId: 'b1', status: 'CLEANING', byUserId: 'u1' });
  });

  it('set fails with 409 (and writes no event) when another request changed the bed first', async () => {
    const prisma = createPrismaMock();
    prisma.bed.updateMany.mockResolvedValue({ count: 0 });
    await expectAppError(svc.set(prisma as never, { id: 'b1', rowVersion: 3 }, 'OCCUPIED', null), 'CONFLICT', 'VERSION_STALE');
    expect(prisma.bedStatusEvent.create).not.toHaveBeenCalled();
  });

  it.each([
    ['VACANT', 'BLOCKED'], ['VACANT', 'CLEANING'], ['AWAITING_EXIT', 'CLEANING'], ['CLEANING', 'VACANT'], ['CLEANING', 'BLOCKED'], ['BLOCKED', 'VACANT'], ['BLOCKED', 'CLEANING'],
  ] as const)('allows %s → %s by hand', (from, to) => {
    expect(() => svc.assertManualTransition(from, to)).not.toThrow();
  });

  it('never lets OCCUPIED be set or left by hand', () => {
    expect(() => svc.assertManualTransition('VACANT', 'OCCUPIED')).toThrow();
    expect(() => svc.assertManualTransition('OCCUPIED', 'VACANT')).toThrow();
    expect(() => svc.assertManualTransition('VACANT', 'AWAITING_EXIT')).toThrow();
  });
});
