// Seed script. Synthetic (fake) data ONLY. Run with: npm run prisma:seed
// Uses the shared identities from src/common/seed-ids.ts (same list as docs/seed-identities.md).
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { SEED_IDS } from '../src/common/seed-ids';

async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    // The four shared fake patients. We do not set `mrn`: the database gives each new row the
    // next file number from patient_mrn_seq. National ids are left empty on purpose so that a
    // fake number can never match a real person.
    const patients = [
      {
        id: SEED_IDS.patient001,
        fullNameAr: 'مريضة تجريبية ١',
        fullNameEn: 'Test Patient One',
        sex: 'FEMALE' as const,
        birthDate: new Date('1992-03-15'),
        maritalStatus: 'MARRIED' as const,
        phone: '01000000001',
        governorate: 'Cairo',
      },
      {
        id: SEED_IDS.patient002,
        fullNameAr: 'مريض تجريبي ٢',
        fullNameEn: 'Test Patient Two',
        sex: 'MALE' as const,
        birthDate: new Date('1989-07-02'),
        maritalStatus: 'MARRIED' as const,
        phone: '01000000002',
        governorate: 'Cairo',
      },
      {
        id: SEED_IDS.patient003,
        fullNameAr: 'مريضة تجريبية ٣',
        fullNameEn: 'Test Patient Three',
        sex: 'FEMALE' as const,
        birthDate: new Date('1995-11-20'),
        maritalStatus: 'MARRIED' as const,
        phone: '01000000003',
        governorate: 'Giza',
      },
      {
        id: SEED_IDS.patient004,
        fullNameAr: 'مريضة تجريبية ٤',
        fullNameEn: 'Test Patient Four',
        sex: 'FEMALE' as const,
        birthDate: new Date('1998-01-09'),
        maritalStatus: 'SINGLE' as const,
        phone: '01000000004',
        governorate: 'Giza',
      },
    ];

    // upsert = "update if it exists, otherwise insert", so the seed can run many times.
    for (const p of patients) {
      await prisma.patient.upsert({ where: { id: p.id }, update: {}, create: p });
    }
    // One legacy identifier, so the identifier endpoints have something to show.
    await prisma.patientIdentifier.upsert({
      where: { system_value: { system: 'PAPER_FILE', value: 'PF-TEST-0004' } },
      update: {},
      create: { patientId: SEED_IDS.patient004, system: 'PAPER_FILE', value: 'PF-TEST-0004' },
    });

    // The shared couple: patient_001 (wife) + patient_002 (husband).
    await prisma.couple.upsert({
      where: { id: SEED_IDS.couple001 },
      update: {},
      create: {
        id: SEED_IDS.couple001,
        femalePatientId: SEED_IDS.patient001,
        malePatientId: SEED_IDS.patient002,
        marriageDate: new Date('2018-06-01'),
        infertilityYears: 3,
      },
    });

    // Two ward rooms with two beds each (room_101, room_102 from docs/seed-identities.md).
    // Room types and beds have no shared ids, so they are found or created by name / code.
    const wardType =
      (await prisma.roomType.findFirst({ where: { name: 'Ward (test)' } })) ??
      (await prisma.roomType.create({ data: { name: 'Ward (test)', level: 'REGULAR' } }));
    const rooms = [
      { id: SEED_IDS.room101, code: '101', floor: 1 },
      { id: SEED_IDS.room102, code: '102', floor: 1 },
    ];
    for (const r of rooms) {
      await prisma.room.upsert({
        where: { id: r.id },
        update: {},
        create: { ...r, unit: 'WARD', roomTypeId: wardType.id },
      });
      for (const code of ['A', 'B']) {
        await prisma.bed.upsert({
          where: { roomId_code: { roomId: r.id, code } },
          update: {},
          create: { roomId: r.id, code },
        });
      }
    }

    // visit_001: the in-patient visit of patient_003 (the pregnant patient in the delivery scenario).
    await prisma.visit.upsert({
      where: { id: SEED_IDS.visit001 },
      update: {},
      create: { id: SEED_IDS.visit001, patientId: SEED_IDS.patient003, visitType: 'INPATIENT' },
    });

    console.log(`Seed finished (${patients.length} fake patients, 1 couple, 2 rooms, 4 beds, 1 visit).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
