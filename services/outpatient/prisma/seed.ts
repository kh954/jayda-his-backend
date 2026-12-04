// Seed script. Synthetic (fake) data ONLY. Run with: npm run prisma:seed
// Uses the shared identities from src/common/seed-ids.ts (same list as docs/seed-identities.md).
// Safe to run many times: everything is an upsert or "create if missing".
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { ConfigService } from '@nestjs/config';
import { AppointmentEventType, PrismaClient, SlotStatus } from '../src/generated/prisma/client';
import { SEED_IDS } from '../src/common/seed-ids';
import { dateToDb, timeToDb } from '../src/common/utils/clock';
import { HospitalClock } from '../src/modules/core/hospital-clock.service';
import { SlotEngine } from '../src/modules/core/slot-engine.service';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const clock = new HospitalClock({ get: () => process.env.HOSPITAL_TIMEZONE ?? 'Africa/Cairo' } as unknown as ConfigService<never, true>);
const engine = new SlotEngine(clock);

// Clinics today (plan, Module 8): Pediatrics and Neonatology, Gynecology, Andrology. Plus OB-GYN and IVF from the shared seed list.
const SPECIALTIES = [
  { code: 'OBSTETRICS_GYNECOLOGY', nameAr: 'النساء والتوليد', nameEn: 'Obstetrics and Gynecology' },
  { code: 'FERTILITY_IVF', nameAr: 'الحقن المجهري وأطفال الأنابيب', nameEn: 'Fertility and IVF' },
  { code: 'PEDIATRICS_NEONATOLOGY', nameAr: 'الأطفال وحديثي الولادة', nameEn: 'Pediatrics and Neonatology' },
  { code: 'ANDROLOGY', nameAr: 'أمراض الذكورة', nameEn: 'Andrology' },
];

const TYPES = [
  { code: 'NEW_VISIT', nameAr: 'كشف جديد', nameEn: 'New visit', durationMinutes: 15 },
  { code: 'FOLLOW_UP', nameAr: 'متابعة', nameEn: 'Follow-up', durationMinutes: 10 },
  { code: 'SCAN', nameAr: 'سونار', nameEn: 'Scan', durationMinutes: 20 },
  { code: 'PROCEDURE', nameAr: 'إجراء بالعيادة', nameEn: 'Clinic procedure', durationMinutes: 30 },
];

async function main() {
  const spec: Record<string, string> = {};
  for (const s of SPECIALTIES) {
    const row = await prisma.specialty.upsert({ where: { code: s.code }, update: {}, create: s });
    spec[s.code] = row.id;
  }

  const clinics = [
    { id: SEED_IDS.clinicObgyn, specialtyId: spec.OBSTETRICS_GYNECOLOGY, nameAr: 'عيادة النساء والتوليد', nameEn: 'OB-GYN clinic', location: 'Ground floor, room 3', defaultSlotMinutes: 15 },
    { id: SEED_IDS.clinicIvf, specialtyId: spec.FERTILITY_IVF, nameAr: 'عيادة الحقن المجهري', nameEn: 'IVF clinic', location: 'First floor, IVF unit', defaultSlotMinutes: 20 },
    { id: undefined, specialtyId: spec.PEDIATRICS_NEONATOLOGY, nameAr: 'عيادة الأطفال وحديثي الولادة', nameEn: 'Pediatrics clinic', location: 'Ground floor, room 6', defaultSlotMinutes: 15 },
    { id: undefined, specialtyId: spec.ANDROLOGY, nameAr: 'عيادة الذكورة', nameEn: 'Andrology clinic', location: 'First floor, room 11', defaultSlotMinutes: 20 },
  ];
  for (const c of clinics) {
    const existing = c.id ? await prisma.clinic.findUnique({ where: { id: c.id } }) : await prisma.clinic.findFirst({ where: { nameAr: c.nameAr } });
    if (!existing) await prisma.clinic.create({ data: { ...(c.id ? { id: c.id } : {}), specialtyId: c.specialtyId, nameAr: c.nameAr, nameEn: c.nameEn, location: c.location, defaultSlotMinutes: c.defaultSlotMinutes } });
  }

  const type: Record<string, string> = {};
  for (const t of TYPES) {
    const row = await prisma.appointmentType.upsert({ where: { code: t.code }, update: {}, create: t });
    type[t.code] = row.id;
  }

  // the two shared fake doctors (staff ids from platform)
  const doctors = [
    { staffId: SEED_IDS.staffDoctor001, displayNameAr: 'د. سارة تجريبية', displayNameEn: 'Dr. Sara Test', title: 'استشاري النساء والتوليد', clinicId: SEED_IDS.clinicObgyn, minutes: 15, weekdays: [6, 1, 3], start: '09:00', end: '13:00', maxOverbook: 2 },
    { staffId: SEED_IDS.staffDoctor002, displayNameAr: 'د. أحمد تجريبي', displayNameEn: 'Dr. Ahmed Test', title: 'استشاري الحقن المجهري', clinicId: SEED_IDS.clinicIvf, minutes: 20, weekdays: [7, 2, 4], start: '10:00', end: '14:00', maxOverbook: 1 },
  ];
  const validFrom = clock.today();
  for (const d of doctors) {
    const profile = await prisma.doctorProfile.upsert({
      where: { staffId: d.staffId },
      update: {},
      create: { staffId: d.staffId, displayNameAr: d.displayNameAr, displayNameEn: d.displayNameEn, title: d.title },
    });
    const dc = await prisma.doctorClinic.upsert({
      where: { doctorProfileId_clinicId: { doctorProfileId: profile.id, clinicId: d.clinicId } },
      update: {},
      create: { doctorProfileId: profile.id, clinicId: d.clinicId, consultationMinutes: d.minutes },
    });
    for (const weekday of d.weekdays) {
      const has = await prisma.scheduleTemplate.findFirst({ where: { doctorClinicId: dc.id, weekday } });
      if (!has) {
        await prisma.scheduleTemplate.create({
          data: { doctorClinicId: dc.id, weekday, startTime: timeToDb(d.start), endTime: timeToDb(d.end), slotMinutes: d.minutes, maxOverbook: d.maxOverbook, validFrom: dateToDb(validFrom) },
        });
      }
    }
  }

  // slots for the next 6 weeks
  const h = engine.horizon(Number(process.env.SLOT_HORIZON_WEEKS ?? 6));
  const result = await prisma.$transaction((tx) => engine.reconcile(tx, h.from, h.to), { timeout: 60_000 });

  const obgyn = await prisma.clinic.findUniqueOrThrow({ where: { id: SEED_IDS.clinicObgyn } });
  await prisma.reminderRule.upsert({
    where: { clinicId_hoursBefore_channel: { clinicId: obgyn.id, hoursBefore: 24, channel: 'SMS' } },
    update: {},
    create: { clinicId: obgyn.id, hoursBefore: 24, channel: 'SMS' },
  });

  // appointment_001: patient_004 with Dr. Sara, first free slot from tomorrow
  if (!(await prisma.appointment.findUnique({ where: { id: SEED_IDS.appointment001 } }))) {
    const sara = await prisma.doctorProfile.findUniqueOrThrow({ where: { staffId: SEED_IDS.staffDoctor001 } });
    const slot = await prisma.slot.findFirst({
      where: { doctorClinic: { doctorProfileId: sara.id, clinicId: obgyn.id }, status: SlotStatus.OPEN, startsAt: { gte: clock.dayBounds(clock.today()).lt } },
      orderBy: { startsAt: 'asc' },
    });
    if (slot) {
      await prisma.$transaction(async (tx) => {
        await tx.appointment.create({
          data: {
            id: SEED_IDS.appointment001,
            patientId: SEED_IDS.patient004,
            patientName: 'مريضة تجريبية ٤',
            patientPhone: '+201000000004',
            clinicId: obgyn.id,
            doctorProfileId: sara.id,
            typeId: type.NEW_VISIT,
            slotId: slot.id,
            startsAt: slot.startsAt,
            bookedBy: SEED_IDS.userAdmin001,
            source: 'RECEPTION',
          },
        });
        await tx.slot.update({ where: { id: slot.id }, data: { status: SlotStatus.BOOKED } });
        await tx.appointmentEvent.create({ data: { appointmentId: SEED_IDS.appointment001, event: AppointmentEventType.BOOKED, by: SEED_IDS.userAdmin001, details: { seed: true } } });
      });
    }
  }

  const counts = { slots: await prisma.slot.count(), appointments: await prisma.appointment.count() };
  console.log(`Seed finished: ${SPECIALTIES.length} specialties, ${clinics.length} clinics, ${TYPES.length} appointment types, 2 doctors.`);
  console.log(`Slots: ${result.created} created now (${counts.slots} in total), appointments: ${counts.appointments}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
