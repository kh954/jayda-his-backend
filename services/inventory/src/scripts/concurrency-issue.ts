// Concurrency check for POST /dispense-vouchers/{id}/issue (spec section 6, "Concurrency test").
// Two DIFFERENT vouchers ask for the LAST cannula in store_pharmacy at the same time: exactly one must win.
// A mocked Prisma cannot show a real row lock, so this runs against the running service and its local database.
//
//   npm run start:dev                 (in another terminal; NODE_ENV=development for /dev/token)
//   npm run concurrency:issue         (BASE_URL defaults to http://localhost:3006/api/v1/inventory)
//
// Rerunnable: it first sets the pharmacy's cannula stock to exactly 1 (stock adjustment), and at the end it
// cancels the winning voucher so the stock goes back to 1 (pass --keep to leave it at 0).
// Exit code 0 when exactly one issue succeeded, the other got 422 INSUFFICIENT_STOCK and the balance ended at 0.
import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '../common/seed-ids';

const BASE = process.env.BASE_URL ?? 'http://localhost:3006/api/v1/inventory';
const STORE = SEED_IDS.storePharmacy;
const CANNULA = SEED_IDS.itemCannula20g;
const KEEP = process.argv.includes('--keep');

interface Res {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  ms: number;
}

let token = '';

async function call(
  method: string,
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<Res> {
  const started = Date.now();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? JSON.parse(text) : null,
    ms: Date.now() - started,
  };
}

function must(res: Res, status: number, what: string): Res {
  if (res.status !== status)
    throw new Error(
      `${what}: expected ${status}, got ${res.status} ${JSON.stringify(res.body)}`,
    );
  return res;
}

/** The cannula's balance in the pharmacy, per batch (the cannula only has its DEFAULT batch). */
async function cannulaInPharmacy(): Promise<{
  qty: number;
  batchId: string | null;
}> {
  const rows = must(
    await call('GET', `/stock-balances?storeId=${STORE}&itemId=${CANNULA}`),
    200,
    'stock balance',
  ).body as { batchId: string; qty: string }[];
  return {
    qty: rows.reduce((s, r) => s + Number(r.qty), 0),
    batchId: rows[0]?.batchId ?? null,
  };
}

async function main() {
  token = must(
    await call('POST', '/dev/token', {
      permissions: [
        'inventory.stock.read',
        'inventory.stock.adjust',
        'inventory.dispense.create',
        'inventory.dispense.issue',
      ],
      staffId: SEED_IDS.staffPharmacist001,
    }),
    201,
    'dev token',
  ).body.accessToken;

  // 1. Exactly one cannula in the pharmacy.
  let { qty, batchId } = await cannulaInPharmacy();
  if (!batchId) {
    const batches = must(
      await call('GET', `/batches?itemId=${CANNULA}&includeExpired=true`),
      200,
      'batches',
    ).body.items as { id: string }[];
    batchId = batches[0]?.id ?? null;
    if (!batchId)
      throw new Error(
        'The cannula has no batch. Run the seed first (npm run prisma:seed).',
      );
  }
  if (qty !== 1) {
    must(
      await call(
        'POST',
        '/stock-adjustments',
        {
          storeId: STORE,
          itemId: CANNULA,
          batchId,
          qtyDelta: String(1 - qty),
          reasonNote: 'Concurrency test: set stock to 1',
        },
        randomUUID(),
      ),
      201,
      'stock adjustment',
    );
  }
  console.log(
    `Start: cannula in store_pharmacy = ${(await cannulaInPharmacy()).qty}`,
  );

  // 2. Two different DRAFT vouchers, 1 cannula each.
  const voucher = async (n: number) =>
    must(
      await call(
        'POST',
        '/dispense-vouchers',
        {
          patientId: SEED_IDS.patient003,
          visitId: SEED_IDS.visit001,
          storeId: STORE,
          lines: [{ itemId: CANNULA, qty: '1' }],
        },
        randomUUID(),
      ),
      201,
      `create voucher ${n}`,
    ).body as { id: string; voucherNo: string; version: number };
  const a = await voucher(1);
  const b = await voucher(2);
  console.log(
    `Vouchers: A = ${a.voucherNo}, B = ${b.voucherNo} (1 cannula each)`,
  );

  // 3. Issue both at the same time.
  const [ra, rb] = await Promise.all([
    call(
      'POST',
      `/dispense-vouchers/${a.id}/issue`,
      { version: a.version },
      randomUUID(),
    ),
    call(
      'POST',
      `/dispense-vouchers/${b.id}/issue`,
      { version: b.version },
      randomUUID(),
    ),
  ]);
  const describe = (name: string, v: { voucherNo: string }, r: Res) =>
    `${name} ${v.voucherNo}: HTTP ${r.status} ${r.status === 200 ? r.body.status : `${r.body.code}/${r.body.reason}`} (${r.ms} ms)`;
  console.log(describe('Issue A', a, ra));
  console.log(describe('Issue B', b, rb));

  const winners = [ra, rb].filter((r) => r.status === 200);
  const losers = [ra, rb].filter(
    (r) => r.status === 422 && r.body.reason === 'INSUFFICIENT_STOCK',
  );
  const finalQty = (await cannulaInPharmacy()).qty;
  const winner = ra.status === 200 ? a : rb.status === 200 ? b : null;
  console.log(winner ? `Winner: ${winner.voucherNo}` : 'Winner: none');
  console.log(`Final balance: cannula in store_pharmacy = ${finalQty}`);

  const ok = winners.length === 1 && losers.length === 1 && finalQty === 0;
  console.log(
    ok
      ? 'RESULT: PASS (exactly one issue took the last unit; no negative stock)'
      : 'RESULT: FAIL',
  );

  // 4. Put the unit back so the seed state is kept (unless --keep).
  if (winner && !KEEP) {
    const won = winners[0].body as { version: number };
    must(
      await call('POST', `/dispense-vouchers/${winner.id}/cancel`, {
        version: won.version,
        reason: 'Concurrency test cleanup',
      }),
      200,
      'cancel winner',
    );
    console.log(
      `Cleanup: cancelled ${winner.voucherNo}; cannula in store_pharmacy = ${(await cannulaInPharmacy()).qty}`,
    );
  }
  process.exit(ok ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
