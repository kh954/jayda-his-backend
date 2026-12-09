/**
 * Every permission code used by access-service endpoints.
 * Format: service.resource.action (team contract, point 6). These codes are PROPOSED by access:
 * they must be registered in platform-service (POST /api/v1/platform/permissions) so roles can include them.
 */
export const PERM = {
  patientRead: 'access.patient.read',
  patientWrite: 'access.patient.write',
  patientMerge: 'access.patient.merge',
  identifierRead: 'access.identifier.read',
  identifierWrite: 'access.identifier.write',
  relatedPersonRead: 'access.related-person.read',
  relatedPersonWrite: 'access.related-person.write',
  coupleRead: 'access.couple.read',
  coupleWrite: 'access.couple.write',
  roomRead: 'access.room.read',
  roomWrite: 'access.room.write',
  bedBoardRead: 'access.bed-board.read',
  bedStatusWrite: 'access.bed.status',
  visitRead: 'access.visit.read',
  visitWrite: 'access.visit.write',
  stayRead: 'access.stay.read',
  stayWrite: 'access.stay.write',
} as const;

export type PermissionCode = (typeof PERM)[keyof typeof PERM];
export const ALL_PERMISSIONS = Object.values(PERM) as PermissionCode[];
