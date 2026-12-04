# outpatient-service (module 8: Outpatient and Scheduling)

Clinics, doctors and their sessions, the slot calendar, appointments, the daily queue, the waitlist and appointment reminders for the Jayda HIS.
Owner: Yehia. Port **3003**, base path **`/api/v1/outpatient`**, database **`jayda_outpatient`** (role `svc_outpatient`).
Stack: NestJS 12, Prisma 7 (PostgreSQL), Swagger, Jest, Node 24, created from `service-template/`.

## Run it

```bash
# once: start PostgreSQL and create the databases (repo root README)
cd services/outpatient
cp .env.example .env            # PowerShell: Copy-Item .env.example .env
npm install
npx prisma migrate dev          # applies the committed migrations
npm run prisma:seed             # fake clinics, doctors, appointment types, slots for 6 weeks, appointment_001
npm run start:dev
```

- Swagger: http://localhost:3003/docs (JSON: `/docs-json`, committed copy: `openapi.json`)
- Health: http://localhost:3003/api/v1/outpatient/health

**Tokens.** In development use `POST /api/v1/outpatient/dev/token` with the permission codes you need (all codes are in `src/common/permissions.ts`, `outpatient.<resource>.<action>`). A login from platform-service is accepted too (same development `JWT_SECRET`), but platform's seeded roles do not carry `outpatient.*` codes yet: add them on platform with `POST /permissions` and `PUT /roles/{id}/permissions` (data only, no code change).

The seed uses the shared fake ids from `docs/seed-identities.md`: clinics `clinic_obgyn` and `clinic_ivf`, doctors for `staff_doctor_001` and `staff_doctor_002`, and `appointment_001` for `patient_004`. Running it twice changes nothing.

## Postman

`postman/outpatient-service.postman_collection.json` holds every endpoint as a saved request with a body and tests (229 requests, 869 assertions), including the error cases. Requests save ids into collection variables for the next ones, so run the whole collection top to bottom:

```bash
npx newman run postman/outpatient-service.postman_collection.json -e postman/local.postman_environment.json
```

In the Postman app: import both files, choose the environment "outpatient - local", then run the collection. Each run creates its own specialty, clinics, doctors and patients, so it can be repeated on the same database. It needs the seed (it reads today's hospital date from the seed OB-GYN clinic) and must run before 23:15 Cairo time (so today still has free slots).

## Tests

`npm test` (102 unit tests, Prisma mocked), `npm run test:e2e` (plumbing, no database), `npm run lint`.

## Endpoints (78)

| Area | Routes |
|---|---|
| Specialties, clinics, appointment types | `POST/GET /specialties`, `GET/PATCH /specialties/{id}`, `POST /specialties/{id}/deactivate`, `.../reactivate`; the same six routes for `/clinics` and `/appointment-types` |
| Doctors | `POST/GET /doctor-profiles`, `GET/PATCH /doctor-profiles/{id}`, `POST .../{id}/deactivate`, `.../reactivate`, `POST /doctor-profiles/{id}/clinics`, `PATCH /doctor-clinics/{id}`, `POST /doctor-clinics/{id}/deactivate`, `.../reactivate` |
| Schedules | `POST /doctor-clinics/{id}/schedule-templates`, `GET /schedule-templates`, `GET/PATCH /schedule-templates/{id}`, `POST/GET /schedule-exceptions`, `GET /schedule-exceptions/{id}`, `POST /schedule-exceptions/{id}/cancel` |
| Slots | `POST /slots/generate`, `GET /slots`, `GET /slots/{id}`, `POST /slots/{id}/hold`, `.../release`, `.../block`, `.../unblock` |
| Appointments | `POST/GET /appointments`, `GET /appointments/{id}`, `GET /appointments/{id}/slip`, `POST /appointments/{id}/reschedule`, `.../cancel`, `.../check-in`, `.../no-show`, `.../follow-up`, `POST /appointments/mark-no-shows` |
| Queue | `POST /queue/walk-ins`, `GET /queue`, `GET /queue/display`, `GET /queue/{id}`, `GET /day-list`, `POST /queue/{id}/call`, `.../requeue`, `.../start`, `.../complete`, `.../leave`, `PATCH /queue/{id}/priority` |
| Waitlist | `POST/GET /waitlist`, `GET /waitlist/{id}`, `GET /waitlist/{id}/matching-slots`, `POST /waitlist/{id}/book`, `POST /waitlist/{id}/cancel` |
| Reminders | `POST/GET /reminder-rules`, `PATCH /reminder-rules/{id}`, `GET /reminders/due` |
| Audit | `GET /audit-events`, `GET /audit-events/verify` |
| Plumbing | `GET /health`, `POST /dev/token` (development only) |

## How it works

- **Sessions → slots.** A doctor works in one or more clinics (`doctor_clinic`). Each has weekly sessions (`schedule_template`: weekday, local start and end time, slot length, how many extra patients may be overbooked). Exceptions change single days: `LEAVE` (one doctor), `HOLIDAY` and `CLOSURE` (one doctor, or the whole hospital when no doctor is given), `EXTRA_SESSION` (one doctor clinic, with times). One engine keeps the `slot` rows in step with all of this: it creates missing future slots, closes free slots the schedule no longer has (`blockReason = SCHEDULE`), reopens them when the schedule has them again, and **never touches a slot with a patient in it** (those are reported as conflicts to move or cancel). It runs after every schedule, exception and activation change, and on `POST /slots/generate` (today + `SLOT_HORIZON_WEEKS`).
- **Booking** (new, reschedule, from the waitlist) goes through one path that locks the slot row (`SELECT ... FOR UPDATE`), so two receptionists can never fill the same place. A patient cannot have two appointments at overlapping times.
- **Day of the visit.** Check-in gives the next queue number of the doctor for that day (numbers are drawn under an advisory lock) and writes `PatientCheckedIn`. Walk-ins join the same queue. The queue moves WAITING → CALLED → IN_CONSULTATION → DONE (or LEFT) and keeps the appointment status in step (ARRIVED → IN_CONSULTATION → COMPLETED).

## Decisions (rules nobody had written down yet; please confirm)

1. **Hospital time.** Sessions, exceptions, "today" and the queue date use `HOSPITAL_TIMEZONE` (Africa/Cairo, with daylight saving). Every instant is stored in UTC; responses also give `localDate` and `localTime`. Weekdays are ISO: 1 = Monday … 7 = Sunday.
2. **One session at a time.** A doctor cannot have two sessions that overlap, in any clinic (`409 SCHEDULE_OVERLAP`). Extra sessions are checked the same way.
3. **Holding a slot.** Reception can hold a free slot for `SLOT_HOLD_MINUTES` (10, at most 60) while registering the patient. Others cannot book it until it is released or expires; an expired hold counts as free without any job.
4. **Overbooking** needs the separate permission `outpatient.appointment.overbook` and the request flag `"overbook": true`, and is limited to the session's `maxOverbook` per day.
5. **Rescheduling** cancels the old appointment (reason kept, `RESCHEDULED` in its history) and creates a new one linked by `rescheduledFrom`. One `AppointmentRescheduled` event is written for the new appointment.
6. **Cancelling** frees the place and the answer lists waitlisted patients who wanted that day, oldest first, so reception can call them. Nothing is booked automatically.
7. **Check-in only on the day.** A no-show can be recorded `NO_SHOW_GRACE_MINUTES` (30) after the start; `POST /appointments/mark-no-shows` does it for the whole day (an end-of-day job).
8. **Queue order:** URGENT, then PRIORITY, then NORMAL; by queue number inside each. One patient at a time per doctor (`409 DOCTOR_BUSY`). A patient who leaves before being seen has the appointment cancelled with the reason.
9. **Waiting-room display** (`GET /queue/display`) shows queue numbers and doctors only, never names.
10. **Switching off** a doctor, a clinic or a doctor's clinic is refused while future patients are booked; the answer lists them (`422 HAS_FUTURE_APPOINTMENTS`). Nothing is deleted.
11. **Waitlist.** Wanted days from today, at most 91 days. One open entry per patient, clinic and doctor. An entry whose days have passed shows as `EXPIRED`. The doctor's follow-up request (`POST /appointments/{id}/follow-up`) creates a waitlist entry from today + `afterDays`.
12. **Reminders.** Outpatient never sends messages. `GET /reminders/due` lists what is due in a window with the exact body for platform `POST /api/v1/platform/notifications` (clinic name, date and time only, no clinical details). Platform has the SMS template `APPOINTMENT_REMINDER`; the WhatsApp rules use `APPOINTMENT_REMINDER_WHATSAPP`, **which must still be added on platform** (`POST /notification-templates`, channel WHATSAPP, same params).
13. **Patient name and phone** are stored as a snapshot on the appointment, queue and waitlist rows, because this service may not read access-service. Events carry ids only.
14. **Appointment slip.** `GET /appointments/{id}/slip` returns the values for platform's `APPOINTMENT_SLIP` template (clinic, doctor, date, time, queue number).

## Database rules (in the migrations)

- `appointment_event` and `audit_event` cannot be changed or deleted (triggers).
- CHECK constraints: weekday 1–7, end after start, slot and session lengths, overbook 0–50, date ranges, queue number ≥ 1, reminder hours 1–168.
- Unique: one slot per doctor clinic and start time, one queue number per doctor and day, one reminder per clinic, hours and channel.

## Notes for the template owner

Same as platform: `src/common/events/transaction-helpers.ts` takes an advisory lock so concurrent writes keep the audit hash chain valid. `src/config/env.validation.ts` has four outpatient-only optional variables.
