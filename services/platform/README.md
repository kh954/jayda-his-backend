# platform-service (module 7: Platform and Administration)

Identity and access, audit, documents and printing, notifications, hospital settings and reference data for the Jayda HIS.
Owner: Yehia. Port **3001**, base path **`/api/v1/platform`**, database **`jayda_platform`** (role `svc_platform`).
Stack: NestJS 12, Prisma 7 (PostgreSQL), Swagger, Jest, Node 24, created from `service-template/`.

## Run it

```bash
# once: start PostgreSQL and create the databases (repo root README)
cd services/platform
cp .env.example .env            # PowerShell: Copy-Item .env.example .env
npm install
npx prisma migrate dev          # applies the committed migrations
npm run prisma:seed             # fake data + development logins (printed at the end)
npm run start:dev
```

- Swagger: http://localhost:3001/docs (JSON: `/docs-json`, committed copy: `openapi.json`)
- Health: http://localhost:3001/api/v1/platform/health

Development logins created by the seed (fake data, local only):

| Username | Password | Roles |
|---|---|---|
| admin | Platform@2026 | PLATFORM_ADMIN |
| dr.sara | Doctor@2026 | DOCTOR |
| nurse.mona | Nurse@2026 | NURSE |
| cashier.omar | Cashier@2026 | CASHIER, AUDITOR |

`POST /api/v1/platform/auth/login` returns an access token. **It is signed with the same development `JWT_SECRET` as every other service, so the other services accept it now** (team contract point 6). The template's `POST /dev/token` still works in development.

## Postman

`postman/platform-service.postman_collection.json` holds every endpoint as a saved request with a body and tests (676 assertions), including the error cases. Requests save ids into collection variables for the next ones, so run the whole collection top to bottom:

```bash
npx newman run postman/platform-service.postman_collection.json -e postman/local.postman_environment.json
```

In the Postman app: import both files, choose the environment "platform - local", set **Settings → General → Working directory** to this folder (the upload requests use `postman/fixtures/*`), then run the collection. Each run uses a fresh run id, so it can be repeated on the same database.

## Tests

`npm test` (140 unit tests, Prisma mocked), `npm run test:e2e` (plumbing, no database), `npm run lint`.

## Endpoints (75)

| Area | Routes |
|---|---|
| Auth | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` |
| Staff | `POST/GET /staff`, `GET/PATCH /staff/{id}`, `POST /staff/{id}/deactivate`, `POST /staff/{id}/reactivate` |
| Users | `POST/GET /users`, `GET /users/{id}`, `PATCH /users/{id}/status`, `POST /users/{id}/reset-password`, `PUT /users/{id}/roles` |
| Roles and permissions | `POST/GET /permissions`, `POST/GET /roles`, `GET/PATCH /roles/{id}`, `PUT /roles/{id}/permissions`, `POST /roles/{id}/deactivate`, `POST /roles/{id}/reactivate` |
| Break-glass | `POST/GET /break-glass-grants`, `GET /break-glass-grants/check`, `GET /break-glass-grants/{id}`, `POST .../{id}/review`, `POST .../{id}/end` |
| Files | `POST /files` (multipart), `GET /files/{id}`, `GET /files/{id}/content` |
| Documents | `POST/GET /document-templates`, `GET /document-templates/{id}`, `POST .../{id}/activate`, `POST .../{id}/deactivate`, `POST/GET /documents`, `GET /documents/{id}`, `GET /documents/{id}/content`, `POST /documents/{id}/print-jobs`, `GET /print-jobs`, `PATCH /print-jobs/{id}/status` |
| Notifications | `POST/GET /notification-templates`, `GET/PATCH /notification-templates/{code}`, `GET /channel-configs`, `GET/PUT /channel-configs/{channel}`, `PUT/GET /opt-ins`, `POST/GET /notifications`, `GET /notifications/inbox`, `GET /notifications/{id}`, `POST /notifications/{id}/cancel`, `POST /notifications/dispatch` |
| Settings and codes | `GET /settings`, `GET/PUT /settings/{key}`, `POST/GET /reference-codes`, `GET /reference-codes/systems`, `GET/PATCH /reference-codes/{id}` |
| Audit | `GET /audit-events`, `GET /audit-events/verify`, `GET /login-attempts` |

Permission codes are listed in `src/common/permissions.ts` (`platform.<resource>.<action>`).

## Decisions (rules nobody had written down yet; please confirm)

1. **Tokens.** Access token: HS256 JWT with the contract claims `sub`, `staffId`, `roles`, `permissions`, `exp`, valid 60 minutes (`ACCESS_TOKEN_TTL_MINUTES`). Refresh token: random, stored only as SHA-256, valid 7 days, **rotated on every refresh**. Reusing an old refresh token ends every session of that user. A disabled user's access token stays valid until it expires, so keep its lifetime short.
2. **Login protection.** The same message for an unknown user and a wrong password (and the same hashing time). 5 wrong passwords in a row within 15 minutes lock the account (`LOGIN_MAX_FAILED_ATTEMPTS`, `LOGIN_LOCK_WINDOW_MINUTES`); an admin unlocks it. Every attempt is stored in `login_attempt`, which cannot be changed (trigger).
3. **Passwords.** scrypt (built into Node, no extra package). 8 to 128 characters, at least one letter and one digit, must not contain the username.
4. **Lock-out safety.** Nobody can deactivate, lock or remove roles from themselves, and the last active `PLATFORM_ADMIN` cannot be disabled or lose `platform.user.write` / `platform.role.write`.
5. **Onboarding a doctor** is two steps, as the plan says: `POST /staff` (here), then outpatient completes the clinic profile. A login is optional: `POST /users`.
6. **Deactivating staff** keeps everything and revokes their refresh tokens. Reactivating does not re-enable a locked or disabled login on its own.
7. **Break-glass.** Self-service, effective at once, at most `BREAK_GLASS_MAX_MINUTES` (240), reason of 20+ characters, one active grant per user and patient, reviewed afterwards by **someone else**. Other services will ask `GET /break-glass-grants/check` in integration.
8. **Documents.** A template version never changes: a new body creates the next version, and rendering uses the newest **active** version. The caller sends every value (the platform reads no other service). Values are HTML-escaped and scripts are refused in templates. **The output is a print-ready HTML page** (A4/A5/A6/label, right-to-left for Arabic) that the browser prints or saves as PDF. A server-side PDF engine with Arabic shaping can replace this later without changing the API. The file row uses source `PDF` for "generated document".
9. **Files** are stored on disk under `FILE_STORAGE_DIR` (not in Git). The type is read from the content, not from the browser. Max `FILE_MAX_MB` (10). Every download is checked against its SHA-256 and audited.
10. **Notifications** follow plan B5. Messages are queued, then `POST /notifications/dispatch` sends due ones; call it from a scheduler later. Each channel can be switched off. SMS and WhatsApp use a `LOG` simulator until a real provider is chosen. Secrets are never stored in the database. SMS/WhatsApp templates may not carry clinical or identifying params. Patients must opt in, and consent is re-checked when sending. Failures retry after 5, 10, ... minutes, up to 3 attempts.
11. **Settings** are JSON values with optimistic concurrency. `discharge.cutoff_time` is seeded as 11:00 but **must be confirmed** (8 AM vs 11 AM).
12. **Audit.** Every write, every document or file read, and every audit search is recorded. `GET /audit-events/verify` recomputes the hash chain.

## Notes for the template owner

- `src/common/events/transaction-helpers.ts`: two concurrent transactions could chain their audit rows to the same previous row and break the hash chain. This copy takes a transaction-level advisory lock and keeps `at` strictly increasing. Tested with 40 parallel writes, chain still valid. Worth moving into `service-template/`.
- `src/config/env.validation.ts`: platform-only optional variables were added (all have defaults).
- The `PrismaService`/`IdempotencyService` code is unchanged.
