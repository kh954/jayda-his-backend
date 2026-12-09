# Enums per service

**Source:** the "Jayda FINAL architecture and workflow plan" (section B6). **Rule:** if the PDF defines the values for a column, use exactly these values. Never invent your own for those columns.
For a column the PDF does **not** define: pick simple values, add them to this file **in the same pull request**, and mention them in the PR description.

**How to write them:** values in UPPER_SNAKE (`IN_CONSULTATION`). In Prisma define `enum QueueState { WAITING CALLED ... }` with `@@map("queue_state")` if you want a snake_case type name. Shared enums (`Sex`, `SourceType`) are repeated in each service that needs them. A change of an enum is one small migration.

## Shared (repeat in each service that needs them)

| Enum | Values | Notes |
|---|---|---|
| SourceType | NATIVE, MIGRATED | Rows created in the system vs rows loaded from legacy/paper |
| Sex | MALE, FEMALE | Not defined in the PDF: confirm (add UNKNOWN if the hospital needs it) |

## platform (identity, documents, notifications)

| Enum | Values |
|---|---|
| StaffType | DOCTOR, NURSE, ANESTHETIST, PHARMACIST, CASHIER, CLERK, ADMIN |
| FileSource | SCAN, SIGNATURE, PDF, UPLOAD (from the PDF's list. PDF also marks documents the platform generates) |
| NotificationChannel | IN_APP, SMS, WHATSAPP (the PDF's "in-app and tablet push, SMS, optional WhatsApp") |
| *Added by platform (not defined in the PDF)* | |
| UserStatus | ACTIVE, LOCKED, DISABLED |
| LoginOutcome | SUCCESS, BAD_CREDENTIALS, ACCOUNT_LOCKED, ACCOUNT_DISABLED, STAFF_INACTIVE |
| DocumentLocale | AR, EN |
| PaperSize | A4, A5, A6, LABEL |
| PrintJobStatus | QUEUED, PRINTED, FAILED, CANCELLED |
| NotificationStatus | QUEUED, SENT, FAILED, CANCELLED |
| RecipientType | USER, STAFF, PATIENT |
| DeliveryOutcome | DELIVERED, FAILED |

## access (patient-access)

| Enum | Values |
|---|---|
| PatientStatus | ACTIVE, MERGED, DECEASED |
| PatientIdentifierSystem | BLUESOFT_CARD, PAPER_FILE, PASSPORT, OTHER |
| RelatedPersonRelation | SPOUSE, GUARANTOR, GUARDIAN, RELATIVE |
| VisitType | OUTPATIENT, INPATIENT, DAY_CASE, EMERGENCY |
| StayStatus | PLANNED, ADMITTED, CLINICALLY_DISCHARGED, FIN_CLEARED, DEPARTED, CANCELLED |
| RoomUnit | WARD, SUITE, NURSERY |
| BedStatus | VACANT, OCCUPIED, AWAITING_EXIT, CLEANING, BLOCKED |
| *Added by access (not defined in the PDF)* | |
| MaritalStatus | SINGLE, MARRIED, DIVORCED, WIDOWED |
| BloodGroup | A_POS, A_NEG, B_POS, B_NEG, AB_POS, AB_NEG, O_POS, O_NEG |
| CoupleStatus | ACTIVE, INACTIVE (proposed by access) |
| VisitStatus | OPEN, CLOSED (proposed by access) |
| PayerType | CASH, COMPANY, SYNDICATE, INSURER (proposed by access) |
| *Still not defined* | episode type: access does not create it; `visit.ivf_cycle_id` and `visit.pregnancy_episode_id` are separate columns (at most one set) |

## outpatient

| Enum | Values |
|---|---|
| ScheduleExceptionKind | LEAVE, HOLIDAY, EXTRA_SESSION, CLOSURE |
| SlotStatus | OPEN, HELD, BOOKED, BLOCKED |
| AppointmentStatus | BOOKED, ARRIVED, IN_CONSULTATION, COMPLETED, NO_SHOW, CANCELLED |
| AppointmentSource | RECEPTION, PHONE, WALK_IN |
| AppointmentEventType | BOOKED, RESCHEDULED, CANCELLED, CHECKED_IN, STARTED, COMPLETED, NO_SHOW |
| QueueState | WAITING, CALLED, IN_CONSULTATION, DONE, LEFT |
| AppointmentTypeExamples (rows, not an enum) | new visit, follow-up, scan, procedure |
| *Added by outpatient (not defined in the PDF)* | |
| QueuePriority | NORMAL, PRIORITY, URGENT (waiting order: URGENT first, then PRIORITY, then NORMAL; by queue number inside each) |
| WaitlistStatus | WAITING, BOOKED, CANCELLED, EXPIRED (a WAITING entry whose wanted days have passed is shown as EXPIRED) |
| ReminderChannel | SMS, WHATSAPP (the patient channels of platform's NotificationChannel; IN_APP is for staff) |

## clinical

| Enum | Values |
|---|---|
| NoteType | DOCTOR, NURSING, PREOP, DISCHARGE, CONSULT |
| VitalContext | WARD, OR, PACU |
| MedicationAdministrationStatus | DUE, GIVEN, HELD, REFUSED, MISSED |
| ClinicalOrderType | LAB, IMAGING, BLOOD |
| FormStatus | DRAFT, SIGNED, AMENDED |
| SignerRole | PATIENT, RELATIVE, WITNESS, DOCTOR, NURSE |
| SurgicalCaseStatus | PLANNED, IN_OR, IN_PACU, DONE, CANCELLED |
| SurgicalCaseSource | MANUAL, SCHEDULER |
| SurgicalTeamRole | SURGEON, ASSISTANT, ANESTHETIST, ANESTHESIA_ASSISTANT, CIRCULATING_NURSE, SCRUB_NURSE, PEDIATRICIAN |
| LaborOnset | SPONTANEOUS, INDUCED, PRE_LABOR_CS |
| UsageContext | OR, ANESTHESIA, PACU, WARD, NURSERY |
| UsageStatus | ACTIVE, REVERSED |
| *Not defined* | encounter type, pregnancy status/outcome, delivery mode, allergy severity/status, problem status, order status, result fields, form status for templates, `or_room` is a number 1 to 4 |

## fertility

| Enum | Values |
|---|---|
| IvfStageType | MONITORING, TRIGGER, OPU, FERTILIZATION, ET, FROZEN_TRANSFER, PREGNANCY_TEST |
| CryoAction | FREEZE, THAW, MOVE, DISCARD |
| EmbryoFate | TRANSFERRED, FROZEN, DISCARDED (the PDF lists these three) |
| *Not defined* | cycle type (the PDF says: fresh, frozen transfer, other types), cycle status/outcome, stage status, pregnancy test type/result |

## inventory

| Enum | Values |
|---|---|
| StoreType | MAIN, PHARMACY, OR, FLOOR, NURSERY |
| StockLedgerReason | RECEIPT, USAGE, DISPENSE, TRANSFER_IN, TRANSFER_OUT, ADJUST, RETURN, WASTE, COUNT_VARIANCE, OPENING_BALANCE |
| DeductTrigger / BillTrigger | USAGE, DISPENSE |
| *Added by inventory (not defined in the PDF)* | |
| ItemCategory | DRUG, ANESTHETIC, SUPPLY, DISINFECTANT, IMPLANT, REAGENT |
| DispenseVoucherStatus | DRAFT, ISSUED, RECEIVED, CANCELLED (the guide's DRAFT, ISSUED, CANCELLED plus RECEIVED for the backlog confirm-received step; phase 1 does not use RECEIVED) |
| *Not an enum* | Unit of measure: `item.base_uom` is text checked against a list kept in the service (PCS, ML, MG, G, VIAL, AMPULE, TABLET, STRIP, BOX), so adding a unit needs no migration |
| *Ledger note* | Cancelling an issued dispense voucher uses reason DISPENSE with a positive qty, `ref_type = 'dispense_voucher_cancel'` and `reversal_of`; no extra StockLedgerReason value |
| *Not defined* | requisition status, purchase order status, stock count status (proposals in `docs/inventory-spec.md`, added when those features are built) |

## billing

| Enum | Values |
|---|---|
| ServiceCategory | ROOM, SURGERY, ANESTHESIA, LAB, IMAGING, PROCEDURE, IVF, FEE, CONSUMABLE, DRUG |
| PricingRuleAppliesTo | CATEGORY, ITEM, SERVICE |
| PricingMethod | COST_PLUS_PCT, FIXED, MANUAL |
| FeeTrigger | ON_ADMISSION, AFTER_CUTOFF, ON_REQUEST, PERIODIC |
| ChargeSourceType | USAGE, DISPENSE, ROOM_NIGHT, SERVICE, PACKAGE_STAGE, FEE, MANUAL |
| InvoiceKind | PATIENT, CONTRACT |
| PaymentMethod | CASH, CARD, TRANSFER, CONTRACT_CREDIT |
| PayerType | COMPANY, SYNDICATE, INSURER |
| *Not defined* | charge status, invoice status, payment status, account status, price list status, approval status, claim batch status, package type, shift status |

## analytics

The PDF defines no enums. Event types come from `docs/event-catalogue.md`.

## Open points to confirm with the mentor
- `Sex` values and whether to allow UNKNOWN.
- Status lists for visits, accounts, invoices and payments (the PDF names the columns but not the values). The service owner proposes them; billing and access should agree on any status that another service watches (for example stay status and account cleared).
