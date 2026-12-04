/**
 * Every permission code used by platform-service endpoints.
 * Format: service.resource.action (team contract, point 6). The seed loads all of them into the
 * `permission` table and gives them to the PLATFORM_ADMIN role.
 */
export const PERM = {
  staffRead: 'platform.staff.read',
  staffWrite: 'platform.staff.write',
  userRead: 'platform.user.read',
  userWrite: 'platform.user.write',
  roleRead: 'platform.role.read',
  roleWrite: 'platform.role.write',
  breakGlassRequest: 'platform.break-glass.request',
  breakGlassRead: 'platform.break-glass.read',
  breakGlassReview: 'platform.break-glass.review',
  documentTemplateRead: 'platform.document-template.read',
  documentTemplateWrite: 'platform.document-template.write',
  documentRender: 'platform.document.render',
  documentRead: 'platform.document.read',
  printJobRead: 'platform.print-job.read',
  printJobWrite: 'platform.print-job.write',
  fileUpload: 'platform.file.upload',
  fileRead: 'platform.file.read',
  notificationTemplateRead: 'platform.notification-template.read',
  notificationTemplateWrite: 'platform.notification-template.write',
  notificationSend: 'platform.notification.send',
  notificationRead: 'platform.notification.read',
  notificationDispatch: 'platform.notification.dispatch',
  channelConfigRead: 'platform.channel-config.read',
  channelConfigWrite: 'platform.channel-config.write',
  optInRead: 'platform.opt-in.read',
  optInWrite: 'platform.opt-in.write',
  settingRead: 'platform.setting.read',
  settingWrite: 'platform.setting.write',
  referenceCodeRead: 'platform.reference-code.read',
  referenceCodeWrite: 'platform.reference-code.write',
  auditRead: 'platform.audit.read',
} as const;

export type PermissionCode = (typeof PERM)[keyof typeof PERM];

/** Human description of each code, used by the seed. */
export const PERMISSION_DESCRIPTIONS: Record<PermissionCode, string> = {
  [PERM.staffRead]: 'List and view staff',
  [PERM.staffWrite]: 'Create, update, deactivate and reactivate staff',
  [PERM.userRead]: 'List and view user accounts',
  [PERM.userWrite]:
    'Create user accounts, change status, reset passwords, assign roles',
  [PERM.roleRead]: 'List and view roles and permissions',
  [PERM.roleWrite]: 'Create and change roles, permissions and their links',
  [PERM.breakGlassRequest]:
    'Request emergency (break-glass) access to a patient',
  [PERM.breakGlassRead]: 'List break-glass grants',
  [PERM.breakGlassReview]: 'Review break-glass grants after the fact',
  [PERM.documentTemplateRead]: 'List and view document templates',
  [PERM.documentTemplateWrite]:
    'Create document template versions and activate or deactivate them',
  [PERM.documentRender]: 'Render a document from a template',
  [PERM.documentRead]: 'List, view and download rendered documents',
  [PERM.printJobRead]: 'List print jobs',
  [PERM.printJobWrite]: 'Create print jobs and update their status',
  [PERM.fileUpload]: 'Upload scans, signatures and other files',
  [PERM.fileRead]: 'View file metadata and download files',
  [PERM.notificationTemplateRead]: 'List and view notification templates',
  [PERM.notificationTemplateWrite]: 'Create and change notification templates',
  [PERM.notificationSend]: 'Queue a notification',
  [PERM.notificationRead]: 'List and view notifications',
  [PERM.notificationDispatch]:
    'Run the notification dispatcher and cancel notifications',
  [PERM.channelConfigRead]: 'View notification channel settings',
  [PERM.channelConfigWrite]: 'Change notification channel settings',
  [PERM.optInRead]: 'View patient message consent',
  [PERM.optInWrite]: 'Record patient message consent',
  [PERM.settingRead]: 'View hospital settings',
  [PERM.settingWrite]: 'Change hospital settings',
  [PERM.referenceCodeRead]: 'View reference codes (ICD-10, governorates, ...)',
  [PERM.referenceCodeWrite]: 'Create and change reference codes',
  [PERM.auditRead]:
    'View the audit log and login attempts, verify the audit chain',
};
