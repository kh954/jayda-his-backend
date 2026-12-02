/**
 * Shared fake identities. MUST match docs/seed-identities.md.
 * Every service's seed and tests use these so services line up when integrated.
 */
export const SEED_IDS = {
  patient001: '4069513b-a2f6-4ac2-bca6-1f1c7a61e93e',
  patient002: '211b5466-8639-4e25-b941-136edbc17f5c',
  patient003: '647134ff-e67a-47cc-b7f6-68283137ed80',
  patient004: 'a98178fc-ad5b-4730-a795-a2c3b4e039a7',
  couple001: '51dcd415-cc3c-4032-8a8e-08f97207b360',
  staffDoctor001: '2050c0f5-8222-4471-abd5-55d1db35f01b',
  staffDoctor002: '463ac4ea-65ed-4c75-86a6-ad2aeeb1699d',
  staffNurse001: '3204c73b-aa68-4471-94e4-e21cdc3dbdb2',
  staffPharmacist001: '87d6f734-2bd3-4001-ab60-25966170e2d3',
  staffCashier001: '2c79b22d-39fa-46a6-b38d-5a50071e5edd',
  staffAdmin001: 'c23a7cf2-e172-462c-8556-f6261980e72b',
  userAdmin001: '9eb42ccf-428f-4de0-847d-0095bc557299',
  itemParacetamol500: '65e25fd9-ab6f-46a0-97cb-5ac46729029d',
  itemCannula20g: '0ea57e52-996b-46a3-92d1-9ba19ad91383',
  itemSutureVicryl2: '1aae5c44-0805-48c0-b372-91709cb535c3',
  itemFentanylControlled: '0cbab9a4-27d1-446f-bc66-d6977b148734',
  storeMain: '1c9ec16d-ae2e-43d0-a221-7bd06a8ecc92',
  storePharmacy: '7d834340-6202-48c1-b90e-7c08dfd834d4',
  storeOr: '2b73d0f9-07f0-46e0-8342-d7de1288ec09',
  clinicObgyn: '068fd282-5e8a-4ac2-ade8-1b8eaf92255e',
  clinicIvf: '7571d117-7e19-4ae2-b306-c413184911dc',
  room101: '08e67671-29fe-4a69-9f52-5cccfc595c8b',
  room102: '58ad3495-b5b4-4e5e-96c6-57e9ca042b0d',
  visit001: '3c7d704c-fcfd-4dfb-901d-b6c633c683fc',
  appointment001: 'b063abac-57a6-4072-aff4-a6101f24e381',
  ivfCycle001: 'd79caad9-3ba4-4f05-8371-8c952011df6b',
} as const;
