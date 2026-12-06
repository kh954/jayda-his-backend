# Event catalogue (prepared, not wired in this phase)

**Owner:** first developer. In this phase a service only **writes** an `outbox_event` row in the same database transaction as the data change. Nothing publishes it and nobody consumes it yet. The transport (message broker or REST calls) is decided in the integration phase. Writing these rows correctly now is what makes integration easy.

Source: the architecture plan's event table. When a payload is agreed, fill the "Payload" column. Until then, use at least the IDs and the fields listed.

## Envelope (same for all events)

`outbox_event`: id, aggregate_type, aggregate_id, event_type, schema_version (start at 1), payload (jsonb), created_at, published_at (null for now). Payloads use camelCase, UUID ids, decimal strings for money and quantities, ISO 8601 UTC dates, and include `occurredAt`.

## Events

| Event | Producer | Future consumers | Payload (minimum) |
|---|---|---|---|
| PatientRegistered, PatientMerged | access | clinical, fertility, billing, analytics | patientId, mrn, name snapshot (merged: keptId, mergedId) |
| VisitOpened, PatientAdmitted, PatientTransferred, PatientDeparted | access | clinical, billing, analytics | visitId, patientId, stayId, bed/room, times |
| ClinicalDischargeCompleted | clinical | billing, access | encounterId, visitId, patientId |
| AccountCleared | billing | access, notification | accountId, visitId |
| PatientItemUsed | clinical | inventory, billing | usageId, patientId, itemId, qty, storeId, batchId?, kitId?, eventAt |
| MedicationAdministered | clinical | inventory, billing | orderId, itemId, qty, patientId, batchId? |
| ItemDispensed | inventory | billing | voucherId, patientId, visitId, lines [itemId, batchId, qty] |
| StockReceived | inventory | billing (price rules), analytics | receiptId, lines [itemId, batchId, qty, unitCost] |
| StockDeducted, StockLow, StockNearExpiry | inventory | billing, analytics, notification | itemId, storeId, batchId?, qty |
| SurgicalCaseCompleted | clinical | billing, analytics | caseId, patientId, team, times |
| DeliveryRecorded | clinical | analytics | deliveryId, mode, times |
| ResultReady, CriticalResult | clinical | notification, analytics | orderId, patientId |
| IVFStageCompleted, CryoStorageDue | fertility | billing, analytics | cycleId, stageId, stageType, patient ids |
| PriceListPublished | billing | analytics | priceListId, version |
| PatientCheckedIn | outpatient | access (opens the outpatient visit), billing (opens the account, posts the consultation fee), analytics | appointmentId (null for a walk-in), queueEntryId, walkIn, patientId, clinicId, doctorProfileId, typeId, typeCode, startsAt, queueDate, queueNo, feeServiceId (the type's fee, else the doctor's), consultationFeeServiceId, followupFeeServiceId, occurredAt |
| DoctorProfileChanged, ClinicChanged | outpatient | access (clinic and doctor lists), analytics | change (CREATED, UPDATED, DEACTIVATED, REACTIVATED, CLINIC_ASSIGNED...), then DoctorProfileChanged: doctorProfileId, staffId, displayNameAr, active, clinics [doctorClinicId, clinicId, active, consultationMinutes, fee ids]; ClinicChanged: clinicId, specialtyId, specialtyCode, nameAr, nameEn, active; occurredAt |
| *Outpatient appointment payload* | outpatient | | appointmentId, patientId, clinicId, doctorProfileId, typeId, startsAt, status, source, ivfCycleId, ivfStageId, occurredAt. Rescheduled adds previousAppointmentId, previousStartsAt, reason (aggregate = the new appointment); Cancelled adds reason. No patient name or phone |
| ChargePosted, InvoiceIssued, PaymentReceived, ShiftClosed | billing | analytics | chargeId/invoiceId/paymentId/shiftId, amounts |
| SurgeryBooked, SurgeryRescheduled (optional) | or-scheduling | clinical, notification | bookingId, caseTime |
| AppointmentBooked, AppointmentRescheduled, AppointmentCancelled, AppointmentNoShow | outpatient | notification, analytics | appointmentId, patientId, clinicId, startsAt |
| StaffCreated, StaffUpdated, StaffDeactivated, StaffReactivated | platform | outpatient (offer profile setup, close future slots), clinical, analytics | staffId, staffType, fullNameAr, fullNameEn, active, occurredAt |
| BreakGlassGranted | platform | analytics, notification (supervisor alert later) | grantId, userId, patientId, expiresAt, occurredAt |
| DocumentRendered | platform | the requesting service, analytics | documentId, templateCode, templateVersion, subjectType, subjectId, fileId, occurredAt |
| NotificationSent, NotificationFailed | platform | the requesting service | notificationId, channel, templateCode, requestedByService, error (failed only), occurredAt |

### Access: payloads as implemented (schema_version 1)

| Event | Payload fields |
|---|---|
| PatientRegistered | patientId, mrn, fullNameAr, fullNameEn, occurredAt |
| PatientMerged | keptId, mergedId, keptMrn, mergedMrn, occurredAt |
| VisitOpened | visitId, patientId, visitType, specialtyId, attendingStaffId, payerType, payerContractId, priceTierId, appointmentId, ivfCycleId, pregnancyEpisodeId, openedAt |
| PatientAdmitted | stayId, visitId, patientId, bedId, bedCode, roomId, roomCode, admittedAt |
| PatientTransferred | stayId, visitId, patientId, reason, fromBedId, fromRoomId, fromRoomCode, toBedId, toRoomId, toRoomCode, transferredAt |
| PatientDeparted | stayId, visitId, patientId, bedId, roomId, roomCode, admittedAt, departedAt |

Access writes no event for plain updates, closing a visit, or bed status changes, because the catalogue above does not list them.

## Rules
- Event names are PascalCase past tense, never renamed. A change of payload shape means a new `schema_version`.
- One event per business fact. Write it in the same transaction as the change, never after.
- Consumers (later) must ignore duplicates using `inbox_event`.
- Cross-service reactions R1–R15 from the earlier plan (Part C) are the checklist of which events are needed. If you find one missing, add a row here.
