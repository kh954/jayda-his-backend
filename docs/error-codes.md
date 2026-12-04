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
| INSUFFICIENT_STOCK | 422 BUSINESS_RULE | Inventory: cannot cover the quantity |
| BATCH_EXPIRED | 422 BUSINESS_RULE | Inventory: only expired batches available |
| CONTROLLED_WITNESS_REQUIRED | 422 BUSINESS_RULE | Controlled item without a witness |
