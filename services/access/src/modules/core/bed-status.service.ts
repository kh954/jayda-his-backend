import { Injectable } from '@nestjs/common';
import { businessRule } from '../../common/errors/app.exception';
import type { Tx } from '../../common/events/transaction-helpers';
import { ensureUpdated } from '../../common/utils/query';
import type { BedStatus } from '../../generated/prisma/client';

/**
 * The one place that changes a bed's status. Used by the stay flows (admit, transfer, discharge, depart)
 * and by the bed board. It updates `bed.current_status` and appends a `bed_status_event` row, so the
 * history can never disagree with the current status.
 */
@Injectable()
export class BedStatusService {
  /**
   * Moves a bed to a new status. `bed.rowVersion` is part of the update's `where`, so two requests
   * that try to take the same bed at the same moment cannot both succeed (409 VERSION_STALE for the loser).
   */
  async set(tx: Tx, bed: { id: string; rowVersion: number }, to: BedStatus, byUserId: string | null): Promise<void> {
    ensureUpdated(
      (await tx.bed.updateMany({ where: { id: bed.id, rowVersion: bed.rowVersion }, data: { currentStatus: to, rowVersion: { increment: 1 } } })).count,
    );
    await tx.bedStatusEvent.create({ data: { bedId: bed.id, status: to, byUserId } });
  }

  /**
   * Manual changes made on the bed board. OCCUPIED is never set or left by hand: only an admission,
   * a transfer or a departure changes it, because those also write the bed assignment.
   */
  assertManualTransition(from: BedStatus, to: BedStatus): void {
    const allowed: Record<BedStatus, BedStatus[]> = {
      VACANT: ['BLOCKED', 'CLEANING'],
      OCCUPIED: [],
      AWAITING_EXIT: ['CLEANING'],
      CLEANING: ['VACANT', 'BLOCKED'],
      BLOCKED: ['VACANT', 'CLEANING'],
    };
    if (from === 'OCCUPIED') {
      throw businessRule('BED_OCCUPIED', 'A bed with a patient in it cannot be changed here. Transfer or discharge the patient first');
    }
    if (!allowed[from].includes(to)) {
      throw businessRule('INVALID_BED_TRANSITION', `A bed cannot go from ${from} to ${to}`, { from, to, allowed: allowed[from] });
    }
  }
}
