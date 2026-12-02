// Seed script. Synthetic (fake) data ONLY. Run with: npm run prisma:seed
// Use the shared identities from src/common/seed-ids.ts (same list as docs/seed-identities.md).
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
// import { SEED_IDS } from '../src/common/seed-ids';

async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    // Template: nothing to seed yet. In your service use upsert so the seed can run many times:
    // await prisma.item.upsert({ where: { id: SEED_IDS.itemParacetamol500 }, update: {}, create: { id: SEED_IDS.itemParacetamol500, ... } });
    console.log('Seed finished (template has no data).');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
