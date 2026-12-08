import type { Tx } from '../../common/events/transaction-helpers';

/**
 * Next document number from number_sequence, inside the caller's transaction.
 * The row update takes a row lock, so two transactions never get the same number.
 * Example: nextNumber(tx, 'dispense_voucher', 'DV') -> "DV-000002".
 */
export async function nextNumber(
  tx: Tx,
  name: string,
  prefix: string,
  scope = '',
): Promise<string> {
  const row = await tx.numberSequence.upsert({
    where: { name_scope: { name, scope } },
    create: { name, scope, nextValue: 2n },
    update: { nextValue: { increment: 1 } },
  });
  const value = row.nextValue - 1n;
  return `${prefix}-${value.toString().padStart(6, '0')}`;
}
