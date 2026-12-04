// Seed script. Synthetic (fake) data ONLY. Run with: npm run prisma:seed
// Uses the shared identities from src/common/seed-ids.ts (same list as docs/seed-identities.md).
// Safe to run many times: everything is an upsert, existing passwords are never overwritten.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type StaffType } from '../src/generated/prisma/client';
import {
  PERM,
  PERMISSION_DESCRIPTIONS,
  type PermissionCode,
} from '../src/common/permissions';
import { SEED_IDS } from '../src/common/seed-ids';
import { hashPassword } from '../src/common/utils/password';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

/** DEVELOPMENT passwords for the fake accounts. Printed at the end. Never use them anywhere real. */
const DEV_USERS = [
  {
    id: SEED_IDS.userAdmin001,
    staffId: SEED_IDS.staffAdmin001,
    username: 'admin',
    password: 'Platform@2026',
    roles: ['PLATFORM_ADMIN'],
  },
  {
    id: undefined,
    staffId: SEED_IDS.staffDoctor001,
    username: 'dr.sara',
    password: 'Doctor@2026',
    roles: ['DOCTOR'],
  },
  {
    id: undefined,
    staffId: SEED_IDS.staffNurse001,
    username: 'nurse.mona',
    password: 'Nurse@2026',
    roles: ['NURSE'],
  },
  {
    id: undefined,
    staffId: SEED_IDS.staffCashier001,
    username: 'cashier.omar',
    password: 'Cashier@2026',
    roles: ['CASHIER', 'AUDITOR'],
  },
];

const STAFF: {
  id: string;
  fullNameAr: string;
  fullNameEn: string;
  staffType: StaffType;
  licenseNo?: string;
  phone: string;
}[] = [
  {
    id: SEED_IDS.staffDoctor001,
    fullNameAr: 'د. سارة تجريبية',
    fullNameEn: 'Dr. Sara Test',
    staffType: 'DOCTOR',
    licenseNo: 'TEST-DOC-001',
    phone: '+201000000101',
  },
  {
    id: SEED_IDS.staffDoctor002,
    fullNameAr: 'د. أحمد تجريبي',
    fullNameEn: 'Dr. Ahmed Test',
    staffType: 'DOCTOR',
    licenseNo: 'TEST-DOC-002',
    phone: '+201000000102',
  },
  {
    id: SEED_IDS.staffNurse001,
    fullNameAr: 'ممرضة منى تجريبية',
    fullNameEn: 'Nurse Mona Test',
    staffType: 'NURSE',
    phone: '+201000000103',
  },
  {
    id: SEED_IDS.staffPharmacist001,
    fullNameAr: 'صيدلي كريم تجريبي',
    fullNameEn: 'Pharmacist Karim Test',
    staffType: 'PHARMACIST',
    licenseNo: 'TEST-PH-001',
    phone: '+201000000104',
  },
  {
    id: SEED_IDS.staffCashier001,
    fullNameAr: 'أمين خزينة عمر تجريبي',
    fullNameEn: 'Cashier Omar Test',
    staffType: 'CASHIER',
    phone: '+201000000105',
  },
  {
    id: SEED_IDS.staffAdmin001,
    fullNameAr: 'مدير النظام التجريبي',
    fullNameEn: 'System Admin Test',
    staffType: 'ADMIN',
    phone: '+201000000106',
  },
];

const ALL_PLATFORM = Object.values(PERM) as PermissionCode[];
const COMMON_READ: PermissionCode[] = [
  PERM.staffRead,
  PERM.referenceCodeRead,
  PERM.settingRead,
  PERM.documentTemplateRead,
  PERM.notificationTemplateRead,
];

const ROLES: {
  code: string;
  name: string;
  description: string;
  system: boolean;
  permissions: PermissionCode[];
}[] = [
  {
    code: 'PLATFORM_ADMIN',
    name: 'Platform administrator',
    description: 'Manages staff, users, roles, templates, settings',
    system: true,
    permissions: ALL_PLATFORM,
  },
  {
    code: 'DOCTOR',
    name: 'Doctor',
    description:
      'Clinicians. Platform part only; clinical permissions are added by the clinical service owner',
    system: false,
    permissions: [
      ...COMMON_READ,
      PERM.breakGlassRequest,
      PERM.documentRender,
      PERM.documentRead,
      PERM.printJobWrite,
      PERM.fileUpload,
      PERM.fileRead,
    ],
  },
  {
    code: 'NURSE',
    name: 'Nurse',
    description: 'Ward and OR nurses',
    system: false,
    permissions: [
      ...COMMON_READ,
      PERM.breakGlassRequest,
      PERM.documentRender,
      PERM.documentRead,
      PERM.printJobWrite,
      PERM.fileUpload,
      PERM.fileRead,
    ],
  },
  {
    code: 'CLERK',
    name: 'Reception clerk',
    description: 'Reception and booking desk',
    system: false,
    permissions: [
      ...COMMON_READ,
      PERM.documentRender,
      PERM.documentRead,
      PERM.printJobWrite,
      PERM.printJobRead,
      PERM.fileUpload,
      PERM.fileRead,
      PERM.notificationSend,
      PERM.optInRead,
      PERM.optInWrite,
    ],
  },
  {
    code: 'PHARMACIST',
    name: 'Pharmacist',
    description: 'Pharmacy and stores',
    system: false,
    permissions: [
      ...COMMON_READ,
      PERM.documentRender,
      PERM.documentRead,
      PERM.printJobWrite,
    ],
  },
  {
    code: 'CASHIER',
    name: 'Cashier',
    description: 'Cashier desk',
    system: false,
    permissions: [
      ...COMMON_READ,
      PERM.documentRender,
      PERM.documentRead,
      PERM.printJobWrite,
      PERM.printJobRead,
    ],
  },
  {
    code: 'AUDITOR',
    name: 'Auditor',
    description: 'Reads the audit log and reviews break-glass access',
    system: false,
    permissions: [
      PERM.auditRead,
      PERM.breakGlassRead,
      PERM.breakGlassReview,
      PERM.staffRead,
      PERM.userRead,
    ],
  },
];

const DOCUMENT_TEMPLATES = [
  {
    code: 'ADMISSION_PERMIT',
    locale: 'AR' as const,
    paperSize: 'A5' as const,
    body:
      '<h2 style="text-align:center">مستشفى جيدة - تصريح دخول</h2>' +
      '<table><tr><td>اسم المريضة:</td><td>{{ patientName }}</td></tr>' +
      '<tr><td>رقم الملف:</td><td>{{ mrn }}</td></tr>' +
      '<tr><td>الغرفة / السرير:</td><td>{{ room }}</td></tr>' +
      '<tr><td>تاريخ الدخول:</td><td>{{ admittedAt }}</td></tr>' +
      '<tr><td>الطبيب المعالج:</td><td>{{ doctorName }}</td></tr></table>',
  },
  {
    code: 'APPOINTMENT_SLIP',
    locale: 'AR' as const,
    paperSize: 'A6' as const,
    body: '<h3>موعد عيادة</h3><p>{{ clinicName }}</p><p>الطبيب: {{ doctorName }}</p><p>التاريخ: {{ date }} - الساعة: {{ time }}</p><p>رقم الدور: {{ queueNo }}</p>',
  },
  {
    code: 'DOOR_CARD',
    locale: 'AR' as const,
    paperSize: 'A5' as const,
    body: '<h1 style="text-align:center">غرفة {{ room }}</h1><p style="text-align:center">{{ patientName }}</p><p style="text-align:center">د. {{ doctorName }}</p>',
  },
];

const NOTIFICATION_TEMPLATES = [
  {
    code: 'APPOINTMENT_REMINDER',
    channel: 'SMS' as const,
    bodyAr:
      'تذكير من مستشفى جيدة: موعدك في {{ clinicName }} يوم {{ date }} الساعة {{ time }}',
    bodyEn:
      'Jayda Hospital reminder: your appointment at {{ clinicName }} on {{ date }} at {{ time }}',
    params: ['clinicName', 'date', 'time'],
  },
  {
    code: 'ROOM_READY',
    channel: 'IN_APP' as const,
    bodyAr: 'الغرفة {{ roomNo }} جاهزة منذ {{ time }}',
    bodyEn: 'Room {{ roomNo }} is ready since {{ time }}',
    params: ['roomNo', 'time'],
  },
  {
    code: 'CRITICAL_RESULT',
    channel: 'IN_APP' as const,
    bodyAr: 'نتيجة حرجة للطلب {{ orderRef }} تحتاج مراجعة',
    bodyEn: 'Critical result for order {{ orderRef }} needs review',
    params: ['orderRef'],
  },
];

const REFERENCE_CODES = [
  { system: 'GOVERNORATE', code: 'CAI', nameAr: 'القاهرة', nameEn: 'Cairo' },
  { system: 'GOVERNORATE', code: 'GIZ', nameAr: 'الجيزة', nameEn: 'Giza' },
  {
    system: 'GOVERNORATE',
    code: 'ALX',
    nameAr: 'الإسكندرية',
    nameEn: 'Alexandria',
  },
  {
    system: 'GOVERNORATE',
    code: 'QAL',
    nameAr: 'القليوبية',
    nameEn: 'Qalyubia',
  },
  { system: 'NATIONALITY', code: 'EG', nameAr: 'مصرية', nameEn: 'Egyptian' },
  { system: 'NATIONALITY', code: 'SD', nameAr: 'سودانية', nameEn: 'Sudanese' },
  {
    system: 'ICD10',
    code: 'O80',
    nameAr: 'ولادة طبيعية منفردة',
    nameEn: 'Encounter for full-term uncomplicated delivery',
  },
  {
    system: 'ICD10',
    code: 'O82',
    nameAr: 'ولادة قيصرية',
    nameEn: 'Encounter for cesarean delivery without indication',
  },
  {
    system: 'ICD10',
    code: 'N97.9',
    nameAr: 'عقم أنثوي غير محدد',
    nameEn: 'Female infertility, unspecified',
  },
  {
    system: 'ICD10',
    code: 'O14.1',
    nameAr: 'تسمم الحمل الشديد',
    nameEn: 'Severe pre-eclampsia',
  },
];

const SETTINGS = [
  {
    key: 'hospital.name_ar',
    value: 'مستشفى جيدة',
    description: 'Hospital name on printed documents',
  },
  {
    key: 'hospital.name_en',
    value: 'Jayda Hospital',
    description: 'Hospital name (English)',
  },
  {
    key: 'billing.currency',
    value: 'EGP',
    description: 'Currency of all amounts',
  },
  {
    key: 'discharge.cutoff_time',
    value: '11:00',
    description:
      'Extra-day cutoff. TO CONFIRM with the hospital: documents say 8 AM and 11 AM',
  },
  {
    key: 'notifications.quiet_hours',
    value: { from: '22:00', to: '08:00' },
    description:
      'No patient SMS in this window (applied by callers when scheduling)',
  },
];

async function main() {
  // permissions
  for (const code of ALL_PLATFORM) {
    await prisma.permission.upsert({
      where: { code },
      update: { description: PERMISSION_DESCRIPTIONS[code] },
      create: { code, description: PERMISSION_DESCRIPTIONS[code] },
    });
  }
  const perms = await prisma.permission.findMany();
  const permId = (code: string) => perms.find((p) => p.code === code)!.id;

  // roles and their permissions (the seed resets the permission list of the roles it owns)
  for (const r of ROLES) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, system: r.system },
      create: {
        code: r.code,
        name: r.name,
        description: r.description,
        system: r.system,
      },
    });
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: [...new Set(r.permissions)].map((c) => ({
        roleId: role.id,
        permissionId: permId(c),
      })),
    });
  }

  // staff (shared identities)
  for (const s of STAFF) {
    await prisma.staff.upsert({
      where: { id: s.id },
      update: {},
      create: { ...s, licenseNo: s.licenseNo ?? null },
    });
  }

  // users: created once, password never overwritten
  for (const u of DEV_USERS) {
    const existing = await prisma.userAccount.findUnique({
      where: { username: u.username },
    });
    if (existing) continue;
    const roles = await prisma.role.findMany({
      where: { code: { in: u.roles } },
    });
    await prisma.userAccount.create({
      data: {
        ...(u.id ? { id: u.id } : {}),
        staffId: u.staffId,
        username: u.username,
        passwordHash: await hashPassword(u.password),
        userRoles: { create: roles.map((r) => ({ roleId: r.id })) },
      },
    });
  }

  for (const t of DOCUMENT_TEMPLATES) {
    const exists = await prisma.documentTemplate.findFirst({
      where: { code: t.code, locale: t.locale },
    });
    if (!exists)
      await prisma.documentTemplate.create({
        data: { ...t, version: 1, createdBy: SEED_IDS.userAdmin001 },
      });
  }

  for (const t of NOTIFICATION_TEMPLATES) {
    await prisma.notificationTemplate.upsert({
      where: { code: t.code },
      update: {},
      create: t,
    });
  }

  await prisma.channelConfig.upsert({
    where: { channel: 'IN_APP' },
    update: {},
    create: { channel: 'IN_APP', enabled: true, provider: 'INTERNAL' },
  });
  await prisma.channelConfig.upsert({
    where: { channel: 'SMS' },
    update: {},
    create: {
      channel: 'SMS',
      enabled: true,
      provider: 'LOG',
      settings: { senderName: 'JAYDA' },
    },
  });
  await prisma.channelConfig.upsert({
    where: { channel: 'WHATSAPP' },
    update: {},
    create: { channel: 'WHATSAPP', enabled: false, provider: 'LOG' },
  });

  // patient_004 (outpatient) agreed to SMS reminders; patient_003 did not
  await prisma.optIn.upsert({
    where: {
      patientId_channel: { patientId: SEED_IDS.patient004, channel: 'SMS' },
    },
    update: {},
    create: {
      patientId: SEED_IDS.patient004,
      channel: 'SMS',
      optedIn: true,
      source: 'RECEPTION_FORM',
      recordedBy: SEED_IDS.userAdmin001,
    },
  });
  await prisma.optIn.upsert({
    where: {
      patientId_channel: { patientId: SEED_IDS.patient003, channel: 'SMS' },
    },
    update: {},
    create: {
      patientId: SEED_IDS.patient003,
      channel: 'SMS',
      optedIn: false,
      source: 'RECEPTION_FORM',
      recordedBy: SEED_IDS.userAdmin001,
    },
  });

  for (const s of SETTINGS) {
    await prisma.hospitalSetting.upsert({
      where: { key: s.key },
      update: {},
      create: { ...s, updatedBy: SEED_IDS.userAdmin001 },
    });
  }

  for (const r of REFERENCE_CODES) {
    await prisma.referenceCode.upsert({
      where: { system_code: { system: r.system, code: r.code } },
      update: {},
      create: r,
    });
  }

  console.log('Seed finished. DEVELOPMENT logins (fake data only):');
  for (const u of DEV_USERS)
    console.log(
      `  ${u.username.padEnd(14)} ${u.password.padEnd(14)} roles: ${u.roles.join(', ')}`,
    );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
