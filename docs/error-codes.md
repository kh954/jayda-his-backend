# Error codes (one shape for every service)

**Owner:** first developer. Add a code here before using it in any service.

## Response body

```json
{
  "statusCode": 422,
  "code": "BUSINESS_RULE",
  "reason": "INSUFFICIENT_STOCK",
  "message": "Not enough stock to issue line 2",
  "details": { "lineId": "..." },
  "correlationId": "same value as the X-Request-Id header"
}
```

`code` is the family and is always one of the list below. `reason` is optional and gives the specific rule. `details` is optional and may be null. Never put stack traces or database messages in the response.

## Codes

| HTTP | code | When |
|---|---|---|
| 401 | UNAUTHENTICATED | No token, bad token, expired token |
| 403 | FORBIDDEN | Valid token, missing permission |
| 400 | VALIDATION_FAILED | Body or query does not match the DTO. `details` lists the fields |
| 404 | NOT_FOUND | The record does not exist |
| 409 | CONFLICT | Version mismatch, duplicate unique value, idempotency key reused with a different request |
| 422 | BUSINESS_RULE | A rule of the domain says no (see reasons) |
| 500 | INTERNAL | Unexpected error. Logged with the correlationId |

## Reasons (add yours here)

| reason | used with | Meaning |
|---|---|---|
| VERSION_STALE | 409 CONFLICT | `version` in the request is older than the stored row |
| IDEMPOTENCY_MISMATCH | 409 CONFLICT | Same `Idempotency-Key`, different request body |
| DUPLICATE | 409 CONFLICT | Unique value already exists |
| INVALID_STATE | 422 BUSINESS_RULE | The record is in a status that doesn't allow this action |
| SLOT_HELD, SLOT_FULL, PATIENT_TIME_CONFLICT | 409 CONFLICT | Outpatient booking: another user holds the slot; the slot is booked (send `overbook` with the overbook permission); the patient already has an appointment at that time |
| SCHEDULE_OVERLAP, DOCTOR_BUSY, ALREADY_IN_QUEUE | 409 CONFLICT | Outpatient: the doctor already has a session at that time (any clinic); the doctor is still with another patient; the patient is already in today's queue |
| SLOT_IN_PAST, SLOT_UNAVAILABLE, OVERBOOK_LIMIT_REACHED, TYPE_INACTIVE, SAME_SLOT | 422 BUSINESS_RULE | Outpatient booking and rescheduling |
| NOT_TODAY, TOO_EARLY, DATE_IN_PAST, DATE_IN_FUTURE | 422 BUSINESS_RULE | Outpatient: check-in and the queue only on the day; no-show only after the grace time; dates that must be in the future or not |
| HAS_FUTURE_APPOINTMENTS, HAS_ACTIVE_CLINICS, SLOT_HAS_APPOINTMENTS | 422 BUSINESS_RULE | Outpatient: a doctor, clinic or assignment with future bookings (listed in `details`), a specialty with active clinics, or a booked slot cannot be closed |
| SPECIALTY_INACTIVE, CLINIC_INACTIVE, DOCTOR_INACTIVE, DOCTOR_NOT_IN_CLINIC | 422 BUSINESS_RULE | Outpatient setup: the specialty, clinic or doctor is switched off, or the doctor does not work in that clinic |
| SESSION_TOO_SHORT, SCHEDULE_BLOCKED, SLOT_OUTSIDE_WAITLIST | 422 BUSINESS_RULE | Outpatient: a session shorter than one slot; unblocking a slot the schedule closed (change the schedule instead); booking a waitlisted patient outside the clinic, doctor or days asked for |
| INVALID_NATIONAL_ID, NATIONAL_ID_MISMATCH | 422 BUSINESS_RULE | Access: the national id is not a valid 14 digit Egyptian id; or the birth date or sex sent does not match what the id says (`details.fromNationalId` shows the derived values) |
| SELF_LINK, LINKED_PATIENT_NOT_FOUND | 422 BUSINESS_RULE | Access related persons: a patient linked to themselves, or the linked patient does not exist |
| SAME_PATIENT, PATIENT_SEX_MISMATCH | 422 BUSINESS_RULE | Access couples (and merge): the same patient twice; the wife is not FEMALE or the husband is not MALE |
| EPISODE_CONFLICT | 422 BUSINESS_RULE | Access visits: an IVF cycle and a pregnancy episode sent on the same visit |
| VISIT_TYPE_NOT_ADMITTABLE, STAY_ALREADY_ACTIVE, STAY_ALREADY_EXISTS, HAS_ACTIVE_STAY | 422 BUSINESS_RULE | Access stays: an outpatient visit cannot have a stay; the visit already has a live stay; the visit already had its (one) stay, finished or cancelled (Part E: stay.visit_id is unique); a visit cannot be closed while a stay is not finished |
| BED_NOT_AVAILABLE, SAME_BED | 422 BUSINESS_RULE | Access admit and transfer: the bed is not VACANT (`details.status`); transfer to the bed the patient is already in |
| BED_OCCUPIED, INVALID_BED_TRANSITION | 422 BUSINESS_RULE | Access bed board: OCCUPIED is never changed by hand; the manual change is not in the allowed table |
| DEPARTURE_BLOCKED | 422 BUSINESS_RULE | Access depart: `details.blockers` lists CLINICAL_DISCHARGE and/or FINANCIAL_CLEARANCE |
| MERGE_BLOCKED | 422 BUSINESS_RULE | Access patient merge: the duplicate has open visits or an active couple (`details` lists their ids) |
| INSUFFICIENT_STOCK | 422 BUSINESS_RULE | Inventory: cannot cover the quantity |
| BATCH_EXPIRED | 422 BUSINESS_RULE | Inventory: only expired batches available, or a goods receipt line whose batch is already expired |
| ITEM_HAS_STOCK_MOVEMENTS | 422 BUSINESS_RULE | Inventory: an item's code or base unit cannot change once it has any stock_ledger row (`details.fields` lists which) |
| BATCH_EXPIRY_MISMATCH | 422 BUSINESS_RULE | Inventory: goods receipt into an existing batch with a different expiry date (`details`: batchNo, existing and requested expiry) |
| CONTROLLED_WITNESS_REQUIRED | 422 BUSINESS_RULE | Controlled item without a witness |
| NOTHING_TO_UPDATE | 422 BUSINESS_RULE | An update request with no field to change (any service may reuse it) |
| SELF_ACTION_NOT_ALLOWED | 422 BUSINESS_RULE | Platform: acting on your own account, roles, staff record or break-glass grant |
| LOCKOUT_PREVENTED | 422 BUSINESS_RULE | Platform: the change would leave no active PLATFORM_ADMIN |
| BAD_CREDENTIALS, ACCOUNT_LOCKED, ACCOUNT_DISABLED, STAFF_INACTIVE | 401 UNAUTHENTICATED | Platform login refused (wrong username/password gives the same message for both) |
| INVALID_REFRESH_TOKEN, REFRESH_TOKEN_REUSED, REFRESH_TOKEN_EXPIRED | 401 UNAUTHENTICATED | Platform refresh refused. REUSED also ends all sessions of the user |
| WEAK_PASSWORD, WRONG_CURRENT_PASSWORD, PASSWORD_REUSED | 422 BUSINESS_RULE | Platform password rules |
| NOTHING_TO_REVOKE | 422 BUSINESS_RULE | Platform logout without a token or allDevices |
| UNKNOWN_PERMISSION, UNKNOWN_ROLE, ROLE_INACTIVE, SYSTEM_ROLE | 422 BUSINESS_RULE | Platform role management |
| UNKNOWN_USER, DURATION_TOO_LONG | 422 BUSINESS_RULE | Platform break-glass request |
| EMPTY_FILE, FILE_TOO_LARGE, UNSUPPORTED_FILE_TYPE, INVALID_RETENTION | 422 BUSINESS_RULE | Platform file upload |
| FILE_MISSING, FILE_INTEGRITY_FAILED, FILE_PATH_INVALID | 500 INTERNAL | Platform: a stored file is missing or does not match its checksum |
| UNSAFE_TEMPLATE, TEMPLATE_NOT_FOUND, MISSING_TEMPLATE_DATA, INVALID_TEMPLATE_DATA | 422 BUSINESS_RULE | Platform document templates and rendering |
| TEMPLATE_PARAMS_MISMATCH, SENSITIVE_PARAM, TEMPLATE_INACTIVE, LOCALE_NOT_AVAILABLE, INVALID_PARAMS | 422 BUSINESS_RULE | Platform notification templates and messages |
| UNSUPPORTED_PROVIDER, SECRET_NOT_ALLOWED, INVALID_CHANNEL | 422 BUSINESS_RULE | Platform channel settings and patient consent |
| INVALID_RECIPIENT, UNKNOWN_RECIPIENT, ADDRESS_REQUIRED, NO_OPT_IN, SCHEDULE_TOO_FAR | 422 BUSINESS_RULE | Platform: queueing a notification |
| VALUE_TOO_LARGE | 422 BUSINESS_RULE | Platform hospital setting above 10 000 characters |
