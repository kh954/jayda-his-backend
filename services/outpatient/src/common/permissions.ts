/**
 * Every permission code used by outpatient-service endpoints.
 * Format: service.resource.action (team contract, point 6). Register them in platform-service
 * (POST /api/v1/platform/permissions) so roles can include them.
 */
export const PERM = {
  specialtyRead: 'outpatient.specialty.read',
  specialtyWrite: 'outpatient.specialty.write',
  clinicRead: 'outpatient.clinic.read',
  clinicWrite: 'outpatient.clinic.write',
  doctorRead: 'outpatient.doctor.read',
  doctorWrite: 'outpatient.doctor.write',
  appointmentTypeRead: 'outpatient.appointment-type.read',
  appointmentTypeWrite: 'outpatient.appointment-type.write',
  scheduleRead: 'outpatient.schedule.read',
  scheduleWrite: 'outpatient.schedule.write',
  slotRead: 'outpatient.slot.read',
  slotWrite: 'outpatient.slot.write',
  appointmentRead: 'outpatient.appointment.read',
  appointmentWrite: 'outpatient.appointment.write',
  appointmentOverbook: 'outpatient.appointment.overbook',
  appointmentCheckIn: 'outpatient.appointment.check-in',
  queueRead: 'outpatient.queue.read',
  queueWrite: 'outpatient.queue.write',
  waitlistRead: 'outpatient.waitlist.read',
  waitlistWrite: 'outpatient.waitlist.write',
  reminderRead: 'outpatient.reminder.read',
  reminderWrite: 'outpatient.reminder.write',
  auditRead: 'outpatient.audit.read',
} as const;

export type PermissionCode = (typeof PERM)[keyof typeof PERM];
export const ALL_PERMISSIONS = Object.values(PERM) as PermissionCode[];
