# Shared seed identities (synthetic only)

**Owner:** first developer. **Rule:** every service's `prisma/seed.ts` uses these exact UUIDs for the entities it needs, so services line up when integrated. These are fake people and fake items. Never put real patient data here.

To add a new shared entity: add a row here in a small pull request, never change an existing UUID.

| Key | UUID | Meaning |
|---|---|---|
| patient_001 | 4069513b-a2f6-4ac2-bca6-1f1c7a61e93e | Fake patient (female, in couple_001) |
| patient_002 | 211b5466-8639-4e25-b941-136edbc17f5c | Fake patient (male, in couple_001) |
| patient_003 | 647134ff-e67a-47cc-b7f6-68283137ed80 | Fake patient (pregnant, delivery) |
| patient_004 | a98178fc-ad5b-4730-a795-a2c3b4e039a7 | Fake patient (outpatient only) |
| couple_001 | 51dcd415-cc3c-4032-8a8e-08f97207b360 | patient_001 + patient_002 |
| staff_doctor_001 | 2050c0f5-8222-4471-abd5-55d1db35f01b | Fake doctor (surgeon) |
| staff_doctor_002 | 463ac4ea-65ed-4c75-86a6-ad2aeeb1699d | Fake doctor (IVF) |
| staff_nurse_001 | 3204c73b-aa68-4471-94e4-e21cdc3dbdb2 | Fake nurse |
| staff_pharmacist_001 | 87d6f734-2bd3-4001-ab60-25966170e2d3 | Fake pharmacist |
| staff_cashier_001 | 2c79b22d-39fa-46a6-b38d-5a50071e5edd | Fake cashier |
| staff_admin_001 | c23a7cf2-e172-462c-8556-f6261980e72b | Fake admin staff |
| user_admin_001 | 9eb42ccf-428f-4de0-847d-0095bc557299 | Fake admin user account |
| item_paracetamol_500 | 65e25fd9-ab6f-46a0-97cb-5ac46729029d | Drug, not controlled |
| item_cannula_20g | 0ea57e52-996b-46a3-92d1-9ba19ad91383 | Consumable, sized |
| item_suture_vicryl_2 | 1aae5c44-0805-48c0-b372-91709cb535c3 | Consumable, batch + expiry |
| item_fentanyl_controlled | 0cbab9a4-27d1-446f-bc66-d6977b148734 | Controlled drug (needs witness) |
| store_main | 1c9ec16d-ae2e-43d0-a221-7bd06a8ecc92 | Main store |
| store_pharmacy | 7d834340-6202-48c1-b90e-7c08dfd834d4 | Pharmacy |
| store_or | 2b73d0f9-07f0-46e0-8342-d7de1288ec09 | OR store |
| clinic_obgyn | 068fd282-5e8a-4ac2-ade8-1b8eaf92255e | OB-GYN clinic |
| clinic_ivf | 7571d117-7e19-4ae2-b306-c413184911dc | IVF clinic |
| room_101 | 08e67671-29fe-4a69-9f52-5cccfc595c8b | Ward room |
| room_102 | 58ad3495-b5b4-4e5e-96c6-57e9ca042b0d | Ward room |
| visit_001 | 3c7d704c-fcfd-4dfb-901d-b6c633c683fc | Visit of patient_003 |
| appointment_001 | b063abac-57a6-4072-aff4-a6101f24e381 | Appointment of patient_004 |
| ivf_cycle_001 | d79caad9-3ba4-4f05-8371-8c952011df6b | IVF cycle of couple_001 |

Use fake names such as "Test Patient One" / "مريضة تجريبية ١". Fake phone numbers only.
