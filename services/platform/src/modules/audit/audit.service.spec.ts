import { createPrismaMock } from '../../../test/helpers/mocks';
import { auditHash, AuditService } from './audit.service';

describe('AuditService.verify', () => {
  function chain(n: number) {
    const rows = [];
    let prev: string | null = null;
    for (let i = 0; i < n; i++) {
      const r: Parameters<typeof auditHash>[0] & { id: string; hash: string } =
        {
          id: `a${i}`,
          at: new Date(Date.UTC(2026, 11, 4, 0, 0, i)),
          actorUserId: 'u',
          action: 'X',
          resourceType: 'staff',
          resourceId: `${i}`,
          outcome: 'SUCCESS',
          detailHash: null,
          prevHash: prev,
          hash: '',
        };
      r.hash = auditHash(r);
      prev = r.hash;
      rows.push(r);
    }
    return rows;
  }

  it('accepts an intact chain', async () => {
    const prisma = createPrismaMock();
    prisma.auditEvent.findMany.mockResolvedValue(chain(5));
    await expect(new AuditService(prisma).verify()).resolves.toMatchObject({
      valid: true,
      checked: 5,
      breaks: [],
    });
  });

  it('finds a changed row and a removed row', async () => {
    const rows = chain(5);
    rows[1].action = 'CHANGED';
    rows.splice(3, 1);
    const prisma = createPrismaMock();
    prisma.auditEvent.findMany.mockResolvedValue(rows);
    const res = await new AuditService(prisma).verify();
    expect(res.valid).toBe(false);
    expect(res.breaks).toEqual([
      expect.objectContaining({ id: 'a1', problem: 'HASH_MISMATCH' }),
      expect.objectContaining({ id: 'a4', problem: 'PREV_HASH_MISMATCH' }),
    ]);
  });
});
