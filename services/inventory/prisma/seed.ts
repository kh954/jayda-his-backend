// Seed script. Synthetic (fake) data ONLY. Run with: npm run prisma:seed
// Shared identities come from src/common/seed-ids.ts (same list as docs/seed-identities.md).
// Inventory-local rows (families, suppliers, batches, ledger...) use the fixed ids below, so reruns are stable.
//
// Safe to run many times:
//  - editable rows use upsert;
//  - stock_ledger and controlled_drug_log are append-only (a trigger blocks UPDATE), so they use
//    createMany({ skipDuplicates: true }) and are never upserted.
// Stock is only put in through stock_ledger rows with reason OPENING_BALANCE (one ref_id per store).
// Batch expiry dates are relative to the day the seed runs and are refreshed on every run, so the
// expired and near-expiry cases stay valid.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { SEED_IDS } from '../src/common/seed-ids';

/** Inventory-local fixed ids (not shared with other services). */
const INV = {
  famAnalgesic: '628377a2-b8e2-4090-906c-7511848d2542',
  famCannula: '36d522fa-7b6e-4e6c-962d-3eae507b5c9d',
  famSuture: 'bd8ac35e-178b-438b-921a-a960deb8d8b3',
  famOpioid: '1387098b-ea37-4730-be61-b244931628ea',
  supplierMedico: '920e08f6-1b15-429b-aea5-1d8838d0dd30',
  supplierNile: 'f2887236-d44a-4888-9646-f4d7f11d4284',
  batchParaMain: '5018247c-814b-476f-bce4-dba4b6f3baec',
  batchParaExpired: '1c4eb901-32f0-4b81-b0d7-6048ea04ada1',
  batchParaNear: '42da9f25-a954-41ac-84d7-20047f4361c6',
  batchCanDefault: '9e8ec8c5-c191-4a38-9b66-3d52be35fa29',
  batchSutMain: 'a369ebc9-204e-4288-8812-5411573411d8',
  batchFenMain: 'cb28d4aa-05e8-4159-9c3f-c60ba1146e2c',
  // ref_id of the opening balance of each store
  openingMain: '1abc5a83-d5f1-45ba-97ee-bfe8336c017b',
  openingPharmacy: '39d13001-4838-4e4a-837b-7dddb01a01ce',
  openingOr: 'd03cf47f-6aa9-4307-895f-6739ed2ffd72',
  voucherDraft: '85558dcb-50cc-4527-8903-a725f076cdde',
  voucherLineParacetamol: '7b8a29e3-78c1-43dd-8d50-b26b55228433',
  voucherLineFentanyl: 'ca059055-49ee-4d3c-888d-32b6f353beaf',
  seqVoucher: '80f96dc8-8a43-4565-9cce-f5da18bb3f2a',
  seqReceipt: 'aded82da-b489-4171-9d85-9be41196fc98',
} as const;

/** Today at 00:00 UTC plus n days (for date-only columns). */
function dayOffset(n: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    // ---- Item families -------------------------------------------------------------------
    const families = [
      { id: INV.famAnalgesic, nameAr: 'مسكنات', nameEn: 'Analgesics' },
      { id: INV.famCannula, nameAr: 'كانيولا', nameEn: 'Cannulas' },
      { id: INV.famSuture, nameAr: 'خيوط جراحية', nameEn: 'Sutures' },
      { id: INV.famOpioid, nameAr: 'مسكنات أفيونية', nameEn: 'Opioids' },
    ];
    for (const f of families)
      await prisma.itemFamily.upsert({
        where: { id: f.id },
        update: {},
        create: f,
      });

    // ---- Suppliers (fake) ----------------------------------------------------------------
    const suppliers = [
      {
        id: INV.supplierMedico,
        code: 'SUP-001',
        name: 'Test Medical Supplies Co.',
        phone: '+20-100-000-0001',
      },
      {
        id: INV.supplierNile,
        code: 'SUP-002',
        name: 'Test Pharma Distributor',
        phone: '+20-100-000-0002',
      },
    ];
    for (const s of suppliers)
      await prisma.supplier.upsert({
        where: { id: s.id },
        update: {},
        create: s,
      });

    // ---- Stores --------------------------------------------------------------------------
    const stores = [
      {
        id: SEED_IDS.storeMain,
        name: 'Main Store',
        storeType: 'MAIN' as const,
        parentStoreId: null,
      },
      {
        id: SEED_IDS.storePharmacy,
        name: 'Pharmacy',
        storeType: 'PHARMACY' as const,
        parentStoreId: SEED_IDS.storeMain,
      },
      {
        id: SEED_IDS.storeOr,
        name: 'OR Store',
        storeType: 'OR' as const,
        parentStoreId: SEED_IDS.storeMain,
      },
    ];
    for (const s of stores)
      await prisma.store.upsert({ where: { id: s.id }, update: {}, create: s });

    // ---- Items ---------------------------------------------------------------------------
    const items = [
      {
        id: SEED_IDS.itemParacetamol500,
        code: 'DRG-0001',
        familyId: INV.famAnalgesic,
        nameAr: 'باراسيتامول ٥٠٠ مجم',
        nameEn: 'Paracetamol 500 mg',
        genericName: 'Paracetamol',
        category: 'DRUG' as const,
        strength: '500 mg',
        baseUom: 'TABLET',
        controlled: false,
        requiresBatch: true,
        requiresExpiry: true,
        deductTrigger: 'DISPENSE' as const,
        billTrigger: 'DISPENSE' as const,
      },
      {
        id: SEED_IDS.itemCannula20g,
        code: 'SUP-0001',
        familyId: INV.famCannula,
        nameAr: 'كانيولا ٢٠ جي',
        nameEn: 'IV Cannula 20G',
        category: 'SUPPLY' as const,
        sizeSpec: '20G',
        baseUom: 'PCS',
        controlled: false,
        requiresBatch: false,
        requiresExpiry: false,
        deductTrigger: 'USAGE' as const,
        billTrigger: 'USAGE' as const,
      },
      {
        id: SEED_IDS.itemSutureVicryl2,
        code: 'SUP-0002',
        familyId: INV.famSuture,
        nameAr: 'خيط فيكريل ٢',
        nameEn: 'Suture Vicryl 2',
        genericName: 'Polyglactin 910',
        category: 'SUPPLY' as const,
        sizeSpec: '2',
        baseUom: 'PCS',
        controlled: false,
        requiresBatch: true,
        requiresExpiry: true,
        deductTrigger: 'USAGE' as const,
        billTrigger: 'USAGE' as const,
      },
      {
        id: SEED_IDS.itemFentanylControlled,
        code: 'DRG-0002',
        familyId: INV.famOpioid,
        nameAr: 'فنتانيل ٥٠ ميكروجرام/مل',
        nameEn: 'Fentanyl 50 mcg/ml',
        genericName: 'Fentanyl citrate',
        category: 'ANESTHETIC' as const,
        strength: '50 mcg/ml',
        baseUom: 'AMPULE',
        controlled: true,
        requiresBatch: true,
        requiresExpiry: true,
        deductTrigger: 'DISPENSE' as const,
        billTrigger: 'DISPENSE' as const,
      },
    ];
    for (const i of items)
      await prisma.item.upsert({ where: { id: i.id }, update: {}, create: i });

    // ---- Barcodes and unit conversions (fake barcodes) -----------------------------------
    const barcodes = [
      {
        id: '0193a0e0-0000-7000-8000-000000000b01',
        itemId: SEED_IDS.itemParacetamol500,
        barcode: '6220000000011',
      },
      {
        id: '0193a0e0-0000-7000-8000-000000000b02',
        itemId: SEED_IDS.itemCannula20g,
        barcode: '6220000000028',
      },
      {
        id: '0193a0e0-0000-7000-8000-000000000b03',
        itemId: SEED_IDS.itemSutureVicryl2,
        barcode: '6220000000035',
      },
      {
        id: '0193a0e0-0000-7000-8000-000000000b04',
        itemId: SEED_IDS.itemFentanylControlled,
        barcode: '6220000000042',
      },
    ];
    for (const b of barcodes)
      await prisma.itemBarcode.upsert({
        where: { id: b.id },
        update: {},
        create: b,
      });

    const conversions = [
      {
        id: '0193a0e0-0000-7000-8000-000000000c01',
        itemId: SEED_IDS.itemParacetamol500,
        fromUom: 'BOX',
        toUom: 'TABLET',
        factor: '20',
      },
      {
        id: '0193a0e0-0000-7000-8000-000000000c02',
        itemId: SEED_IDS.itemParacetamol500,
        fromUom: 'STRIP',
        toUom: 'TABLET',
        factor: '10',
      },
      {
        id: '0193a0e0-0000-7000-8000-000000000c03',
        itemId: SEED_IDS.itemCannula20g,
        fromUom: 'BOX',
        toUom: 'PCS',
        factor: '50',
      },
      {
        id: '0193a0e0-0000-7000-8000-000000000c04',
        itemId: SEED_IDS.itemSutureVicryl2,
        fromUom: 'BOX',
        toUom: 'PCS',
        factor: '12',
      },
      {
        id: '0193a0e0-0000-7000-8000-000000000c05',
        itemId: SEED_IDS.itemFentanylControlled,
        fromUom: 'BOX',
        toUom: 'AMPULE',
        factor: '10',
      },
    ];
    for (const c of conversions)
      await prisma.unitConversion.upsert({
        where: { id: c.id },
        update: {},
        create: c,
      });

    // ---- Batches -------------------------------------------------------------------------
    // Cannula does not require a batch: it uses its one DEFAULT batch (no expiry).
    const receivedAt = dayOffset(-60);
    const batches = [
      {
        id: INV.batchParaMain,
        itemId: SEED_IDS.itemParacetamol500,
        batchNo: 'PARA-2601',
        expiryDate: dayOffset(540),
        supplierId: INV.supplierNile,
        unitCost: '0.5000',
      },
      {
        id: INV.batchParaExpired,
        itemId: SEED_IDS.itemParacetamol500,
        batchNo: 'PARA-2501-EXP',
        expiryDate: dayOffset(-30),
        supplierId: INV.supplierNile,
        unitCost: '0.4500',
      },
      {
        id: INV.batchParaNear,
        itemId: SEED_IDS.itemParacetamol500,
        batchNo: 'PARA-2509-NEAR',
        expiryDate: dayOffset(20),
        supplierId: INV.supplierNile,
        unitCost: '0.4800',
      },
      {
        id: INV.batchCanDefault,
        itemId: SEED_IDS.itemCannula20g,
        batchNo: 'DEFAULT',
        expiryDate: null,
        supplierId: INV.supplierMedico,
        unitCost: '12.0000',
      },
      {
        id: INV.batchSutMain,
        itemId: SEED_IDS.itemSutureVicryl2,
        batchNo: 'VIC-2602',
        expiryDate: dayOffset(365),
        supplierId: INV.supplierMedico,
        unitCost: '85.0000',
      },
      {
        id: INV.batchFenMain,
        itemId: SEED_IDS.itemFentanylControlled,
        batchNo: 'FEN-2603',
        expiryDate: dayOffset(365),
        supplierId: INV.supplierNile,
        unitCost: '25.0000',
      },
    ];
    for (const b of batches) {
      await prisma.batch.upsert({
        where: { id: b.id },
        update: { expiryDate: b.expiryDate }, // keep expired / near-expiry cases valid on every run
        create: { ...b, receivedAt },
      });
    }
    const costOf = new Map<string, string>(
      batches.map((b) => [b.id, b.unitCost]),
    );

    // ---- Opening stock: stock_ledger rows only (append-only, never upserted) -------------
    const L = (
      id: string,
      storeId: string,
      refId: string,
      itemId: string,
      batchId: string,
      qty: string,
    ) => ({
      id,
      storeId,
      itemId,
      batchId,
      qtyDelta: qty,
      reason: 'OPENING_BALANCE' as const,
      refType: 'opening_balance',
      refId,
      unitCost: costOf.get(batchId)!,
      enteredBy: SEED_IDS.userAdmin001,
      note: 'Seed opening balance (synthetic)',
    });
    const ledger = [
      // store_main
      L(
        '7fc7628b-b3c4-47b2-84c7-13045e0d2114',
        SEED_IDS.storeMain,
        INV.openingMain,
        SEED_IDS.itemParacetamol500,
        INV.batchParaMain,
        '1000',
      ),
      L(
        '05df705f-5f40-417c-9bd5-751bd93849d7',
        SEED_IDS.storeMain,
        INV.openingMain,
        SEED_IDS.itemCannula20g,
        INV.batchCanDefault,
        '200',
      ),
      // store_pharmacy: normal, expired, near-expiry paracetamol; exactly 1 cannula; controlled fentanyl
      L(
        '8edbacb3-7d48-4018-a8cb-ba0a8e2c9773',
        SEED_IDS.storePharmacy,
        INV.openingPharmacy,
        SEED_IDS.itemParacetamol500,
        INV.batchParaMain,
        '500',
      ),
      L(
        '8998c02a-0433-4d52-b035-d8366bd61a44',
        SEED_IDS.storePharmacy,
        INV.openingPharmacy,
        SEED_IDS.itemParacetamol500,
        INV.batchParaExpired,
        '50',
      ),
      L(
        '7ca380ad-531a-4490-8adb-3706c1fb57cc',
        SEED_IDS.storePharmacy,
        INV.openingPharmacy,
        SEED_IDS.itemParacetamol500,
        INV.batchParaNear,
        '30',
      ),
      L(
        '4c96d657-e801-4ea0-a8bf-1066065397de',
        SEED_IDS.storePharmacy,
        INV.openingPharmacy,
        SEED_IDS.itemCannula20g,
        INV.batchCanDefault,
        '1',
      ),
      L(
        'b348f2c1-62a5-40c8-8569-5c48f7921a95',
        SEED_IDS.storePharmacy,
        INV.openingPharmacy,
        SEED_IDS.itemFentanylControlled,
        INV.batchFenMain,
        '20',
      ),
      // store_or
      L(
        'c2d29c57-4059-4337-b82b-6e818708c0c3',
        SEED_IDS.storeOr,
        INV.openingOr,
        SEED_IDS.itemCannula20g,
        INV.batchCanDefault,
        '50',
      ),
      L(
        'bbc0e2f4-e946-4afa-92a4-e57863a880a9',
        SEED_IDS.storeOr,
        INV.openingOr,
        SEED_IDS.itemSutureVicryl2,
        INV.batchSutMain,
        '100',
      ),
      L(
        'f2acae47-4662-4c1f-a277-a6d4e55b903f',
        SEED_IDS.storeOr,
        INV.openingOr,
        SEED_IDS.itemFentanylControlled,
        INV.batchFenMain,
        '10',
      ),
    ];
    const ledgerResult = await prisma.stockLedger.createMany({
      data: ledger,
      skipDuplicates: true,
    });

    // Every controlled movement has a witnessed controlled_drug_log row (append-only).
    const logResult = await prisma.controlledDrugLog.createMany({
      data: [
        {
          id: 'ad252c1e-40fe-46c8-8ef7-0be330ede272',
          ledgerEntryId: 'b348f2c1-62a5-40c8-8569-5c48f7921a95',
          witnessId: SEED_IDS.staffPharmacist001,
          reason: 'Opening balance',
        },
        {
          id: 'de41b08e-4244-4ec8-a62d-938e6b5597da',
          ledgerEntryId: 'f2acae47-4662-4c1f-a277-a6d4e55b903f',
          witnessId: SEED_IDS.staffPharmacist001,
          reason: 'Opening balance',
        },
      ],
      skipDuplicates: true,
    });

    // ---- Number sequences ----------------------------------------------------------------
    // The seeded draft voucher uses DV-000001, so the voucher sequence starts at 2.
    await prisma.numberSequence.upsert({
      where: { id: INV.seqVoucher },
      update: {},
      create: {
        id: INV.seqVoucher,
        name: 'dispense_voucher',
        scope: '',
        nextValue: 2n,
      },
    });
    await prisma.numberSequence.upsert({
      where: { id: INV.seqReceipt },
      update: {},
      create: {
        id: INV.seqReceipt,
        name: 'goods_receipt',
        scope: '',
        nextValue: 1n,
      },
    });

    // ---- One DRAFT dispense voucher for patient_003 / visit_001 --------------------------
    await prisma.dispenseVoucher.upsert({
      where: { id: INV.voucherDraft },
      update: {},
      create: {
        id: INV.voucherDraft,
        voucherNo: 'DV-000001',
        patientId: SEED_IDS.patient003,
        patientName: 'Test Patient Three',
        patientMrn: 'TEST-MRN-0003',
        visitId: SEED_IDS.visit001,
        storeId: SEED_IDS.storePharmacy,
        status: 'DRAFT',
      },
    });
    const lines = [
      {
        id: INV.voucherLineParacetamol,
        voucherId: INV.voucherDraft,
        itemId: SEED_IDS.itemParacetamol500,
        qty: '20',
      },
      {
        id: INV.voucherLineFentanyl,
        voucherId: INV.voucherDraft,
        itemId: SEED_IDS.itemFentanylControlled,
        qty: '2',
      },
    ];
    for (const l of lines)
      await prisma.dispenseLine.upsert({
        where: { id: l.id },
        update: {},
        create: l,
      });

    console.log(
      `Seed finished: ${items.length} items, ${stores.length} stores, ${batches.length} batches, ` +
        `ledger rows inserted ${ledgerResult.count}/${ledger.length}, controlled log rows inserted ${logResult.count}/2.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
