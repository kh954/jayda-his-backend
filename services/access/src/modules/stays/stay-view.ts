import { iso } from '../../common/utils/query';
import type { Bed, BedAssignment, Room, Stay, StayCompanion, Visit } from '../../generated/prisma/client';
import type { StayResponseDto } from './dto/stays.dto';

export type StayRow = Stay & {
  visit: Pick<Visit, 'patientId'>;
  companions: StayCompanion[];
  assignments: (BedAssignment & { bed: Bed & { room: Room } })[];
};

/** What still blocks a departure (PDF: separate clinical and financial clearance, so staff can see what blocks it). */
export function departureBlockers(s: Pick<Stay, 'status' | 'clinicalDischargeAt' | 'financialClearAt'>): string[] {
  if (!['ADMITTED', 'CLINICALLY_DISCHARGED', 'FIN_CLEARED'].includes(s.status)) return [];
  const out: string[] = [];
  if (!s.clinicalDischargeAt) out.push('CLINICAL_DISCHARGE');
  if (!s.financialClearAt) out.push('FINANCIAL_CLEARANCE');
  return out;
}

/** The status that follows from the two clearance timestamps of an admitted stay. */
export function statusFromClearances(s: { clinicalDischargeAt: Date | null; financialClearAt: Date | null }): 'ADMITTED' | 'CLINICALLY_DISCHARGED' | 'FIN_CLEARED' {
  if (s.clinicalDischargeAt && s.financialClearAt) return 'FIN_CLEARED';
  if (s.clinicalDischargeAt) return 'CLINICALLY_DISCHARGED';
  return 'ADMITTED';
}

export function toStayView(s: StayRow): StayResponseDto {
  const open = s.assignments.find((a) => a.toTs === null);
  return {
    id: s.id,
    visitId: s.visitId,
    patientId: s.visit.patientId,
    status: s.status,
    admissionReason: s.admissionReason,
    packageId: s.packageId,
    admittedAt: iso(s.admittedAt),
    expectedDischargeAt: iso(s.expectedDischargeAt),
    clinicalDischargeAt: iso(s.clinicalDischargeAt),
    financialClearAt: iso(s.financialClearAt),
    departedAt: iso(s.departedAt),
    dischargeCondition: s.dischargeCondition,
    currentBed: open ? { bedId: open.bedId, bedCode: open.bed.code, roomId: open.bed.roomId, roomCode: open.bed.room.code } : null,
    departureBlockers: departureBlockers(s),
    companions: [...s.companions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((c) => ({ id: c.id, fullName: c.fullName, nationalId: c.nationalId, relation: c.relation })),
    createdAt: iso(s.createdAt),
    updatedAt: iso(s.updatedAt),
    version: s.rowVersion,
  };
}

export const STAY_INCLUDE = {
  visit: { select: { patientId: true } },
  companions: true,
  assignments: { where: { toTs: null }, include: { bed: { include: { room: true } } } },
} as const;
