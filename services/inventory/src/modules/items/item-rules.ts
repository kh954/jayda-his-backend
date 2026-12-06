import {
  BillTrigger,
  DeductTrigger,
  ItemCategory,
} from '../../generated/prisma/client';

/**
 * Units of measure accepted for item.base_uom (spec section 3: text checked against a list kept
 * in the service, not an enum, so adding a unit needs no migration).
 */
export const UOM_LIST = [
  'PCS',
  'ML',
  'MG',
  'G',
  'VIAL',
  'AMPULE',
  'TABLET',
  'STRIP',
  'BOX',
] as const;

/**
 * Default triggers by category (spec: "Triggers default by category").
 * Medicines leave the pharmacy on a dispense voucher; consumables, implants, disinfectants and
 * reagents are floor / OR stock deducted when used (decisions log #7).
 */
export const DEFAULT_TRIGGERS: Record<
  ItemCategory,
  { deductTrigger: DeductTrigger; billTrigger: BillTrigger }
> = {
  DRUG: { deductTrigger: 'DISPENSE', billTrigger: 'DISPENSE' },
  ANESTHETIC: { deductTrigger: 'DISPENSE', billTrigger: 'DISPENSE' },
  SUPPLY: { deductTrigger: 'USAGE', billTrigger: 'USAGE' },
  DISINFECTANT: { deductTrigger: 'USAGE', billTrigger: 'USAGE' },
  IMPLANT: { deductTrigger: 'USAGE', billTrigger: 'USAGE' },
  REAGENT: { deductTrigger: 'USAGE', billTrigger: 'USAGE' },
};

export interface TrackingFlags {
  controlled: boolean;
  requiresBatch: boolean;
  requiresExpiry: boolean;
}

/**
 * Returns the problems with a combination of tracking flags (empty when valid):
 * - a controlled item must require a batch (spec: "Controlled items must require batch");
 * - an item that requires an expiry must require a batch, because the expiry lives on the batch
 *   (decisions log #3: items without batch tracking use the DEFAULT batch, which has no expiry).
 */
export function trackingProblems(
  f: TrackingFlags,
): { field: string; message: string }[] {
  const problems: { field: string; message: string }[] = [];
  if (f.controlled && !f.requiresBatch)
    problems.push({
      field: 'requiresBatch',
      message: 'A controlled item must require a batch',
    });
  if (f.requiresExpiry && !f.requiresBatch)
    problems.push({
      field: 'requiresBatch',
      message: 'An item that requires an expiry must require a batch',
    });
  return problems;
}
