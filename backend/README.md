# Salon2 backend (Phase 1)

Separate Node.js/TypeScript API: Fastify 5, Prisma 7, PostgreSQL 16. The existing booking flow remains public and guest-compatible. Administrator sign-in is server-backed; this phase adds separate customer accounts and persistence APIs for customer profiles/history/notifications, CMS, lookbook, media and audit. Existing frontend localStorage flows are intentionally unchanged and are not connected to these new APIs. No payment integration is included.

## Requirements

- Node.js 22.12 or newer
- npm
- Docker Engine with Docker Compose (only for the local PostgreSQL option)

## Local setup

From this directory:

```sh
cp .env.example .env
docker compose up -d postgres
npm ci
npm run db:generate
npm run db:deploy
npm run db:seed
npm run dev
```

The API listens on port `4000` and defaults to loopback (`HOST=127.0.0.1`); configure `HOST=0.0.0.0` only when a network-facing deployment requires it. `GET /health` checks the database connection. Set `CUSTOMER_ALLOWED_ORIGINS` to exact customer-app origins (it falls back to `ADMIN_ALLOWED_ORIGINS` if unset); customer sign-in and writes fail closed without an exact origin allowlist. Set `MEDIA_STORAGE_DIR` to a durable private volume path. The default `./media-objects` directory is ignored by Git and uses restrictive directory/file modes; deployments must use persistent storage with encrypted disks/backups and must not serve the object directory as a static web root. To stop PostgreSQL, run `docker compose down`; its named volume remains. To remove the local database volume deliberately, run `docker compose down -v` (this deletes local database data). Do not apply migrations to a database until its identity and disposable/production role are confirmed.

Admin sign-in requires runtime-only `ADMIN_BOOTSTRAP_USERNAME`, `ADMIN_BOOTSTRAP_PASSWORD`, and `ADMIN_ALLOWED_ORIGINS` configuration. The bootstrap username must be 3–64 lowercase letters/digits/dot/underscore/hyphen after normalization; the password must be at least 16 characters with at least 8 distinct characters. Set `ADMIN_ALLOWED_ORIGINS` to a comma-separated list of exact origins (scheme + host + optional port; no paths or wildcards), e.g. the exact local frontend origin used by your browser. Never commit these values or put a bootstrap password in source control. On startup, the backend creates the initial account only if none exists; the password is hashed with Node scrypt before storage. The bootstrap variables are removed from the running process environment after the attempt. Remove them from the deployment environment after initial provisioning; subsequent starts do not change an existing account. A missing origin allowlist fails closed for login and admin mutations.

`db:seed` imports only the project’s already-existing `seedCategories()`, `seedSpecialists()`, and `seedSettings()` values from `../src/lib/seed.ts`; it does not create customers or bookings and does not overwrite existing rows. No new business names, prices, staff, hours, or deposit percentages are fabricated. If there are edits in a browser’s localStorage, this backend does not import them. Keep `.env` local and replace Docker-only values before any non-local deployment.

The checked-in `20261213000000_admin_auth` and `20261214000000_customer_content_data` migrations are additive. The new migration creates customer/account, content, media, notification, preference, and activity tables plus a nullable `Booking.customerProfileId`; it does not seed, reset, rewrite, or infer links for existing business/customer records. Existing guest bookings remain unlinked until an explicitly authorized future process maps them. Prisma Client generation is required after schema changes. Apply migrations only to a deliberately selected database; integration tests must use the isolated disposable CI database or another disposable database, never a developer's real/local data database.

### Admin authentication

Administrator passwords are hashed with Node’s memory-hard `scrypt` (N=32768, r=8, p=1, random per-password salt); no password or client-side role grants administrator access. Session credentials are 32-byte cryptographically random tokens delivered only in an HttpOnly cookie. PostgreSQL stores only SHA-256 hashes of session tokens. The stable CSRF token is HMAC-derived from its HttpOnly session token, bound to that session, and not stored in PostgreSQL; repeated session reads across tabs do not rotate or invalidate it. Sessions expire after eight hours, are rotated at login, and are revoked at logout. State-changing admin routes can use the reusable `createAdminGuard` with exact-Origin and CSRF checks. Login permits eight failed attempts per `(remote address, normalized username)` per 15-minute window in this single process; failed customer identifiers use separate buckets. Use a shared limiter/store before multi-instance deployment. No CORS wildcard is enabled.

The new customer account API is a backend capability only; the frontend registration/login continues its existing browser-only flow. Existing localStorage data is not migrated, inspected, or deleted. A local customer role/password never grants an admin session. The demo admin credential was removed from the interface and new in-memory seed; pre-existing browser storage may still contain old records, but those cannot establish an admin session.

For a production build after configuring `DATABASE_URL` and generating the client:

```sh
npm run build
npm start
```

`npm run db:migrate` creates/applies a development migration; use `npm run db:deploy` for applying checked-in migrations. Prisma client generation is required before build/start. The development server uses Node’s `.env` loader.

## API

JSON responses use `{ "data": ... }` for collections and created records. Errors use `{ "error": { "code", "message" } }`.

| Method and path | Purpose |
|---|---|
| `GET /health` | API and PostgreSQL readiness; returns 503 when PostgreSQL is unavailable. |
| `POST /api/admin/auth/login` | Exact-Origin-checked administrator login; rotates any presented session and sets an HttpOnly, SameSite=Strict cookie (Secure in production). |
| `GET /api/admin/auth/session` | Validates the server-side session and returns the admin identity plus the stable, session-bound CSRF token; response is not cacheable. |
| `POST /api/admin/auth/logout` | Requires the allowlisted Origin and matching CSRF header, revokes the hashed session token, and clears the cookie. |
| `GET /api/categories` | Active categories and subcategories, sorted by their stored order. |
| `GET /api/services` | Active bookable units. A parent with active children is not bookable; its active children are. |
| `GET /api/specialists` | Active specialists with category links, weekly hours/breaks, and day-off dates. |
| `GET /api/booking-settings` | Read-only global deposit settings from PostgreSQL for booking previews. |
| `GET /api/availability?date=YYYY-MM-DD&specialistId=…&serviceId=…` | Candidate slots for the stored service duration and specialist schedule. |
| `POST /api/bookings` | Create a guest booking. Server loads price/deposit/duration and availability from PostgreSQL; client-supplied amounts/status/payment fields are rejected. Success is HTTP 201. |

Example booking request:

```json
{
  "serviceId": "<bookable-category-id>",
  "specialistId": "<specialist-id>",
  "date": "2030-01-07",
  "timeSlot": "09:00",
  "customerName": "Customer name",
  "customerPhone": "phone number",
  "customerEmail": "optional@example.test",
  "notes": "Optional request"
}
```

IDs are read from the database API; the example contains no seeded business IDs or fabricated prices. The API accepts customer contact details because Phase 1 has no customer-authentication endpoint. `customerId`, if supplied, is informational and is not identity-verified. Do not expose this unauthenticated booking API publicly until appropriate abuse controls are added.

Dates and working-hour weekdays use the existing Gregorian ISO date and Persian week convention (Saturday `0` through Friday `6`). The salon timezone defaults to `Asia/Tehran` from the existing project location and can be configured with `SALON_TIME_ZONE`. The existing half-hour start-time options (09:00–19:00) are reused. Specialist hours, breaks, days off, holidays, capacity, active booking statuses, service duration, and overlap checks are evaluated server-side.

### Booking and payment rules

- Prices and fixed deposit amounts are integer Toman values in PostgreSQL (`INTEGER` columns); percentage deposits are calculated server-side and rounded to the nearest Toman.
- A service-specific deposit overrides the existing global deposit setting; otherwise the global setting is used when enabled, matching the current client business rule.
- A deposit booking is stored as `awaiting_payment` and `unpaid`. A booking without a deposit is `pending` and `unpaid`.
- There is no payment endpoint or gateway. No successful payment is simulated; payment status must remain unpaid until a later verified integration exists.
- Booking writes take a PostgreSQL transaction-scoped advisory lock for the specialist/date, then re-read availability before inserting. Same-day overlaps count against `capacityPerSlot`; cancelled and rejected bookings do not occupy capacity. This serializes API writes across multiple backend processes. Direct database writes that bypass the API do not participate in that lock.

## Tests

```sh
npm test
npm run build
```

The API tests include in-memory repositories and PostgreSQL integration tests. The PostgreSQL tests require `TEST_DATABASE_URL` and perform writes, so run them only against a disposable test database created for that test run. They cover advisory-lock booking concurrency, the real Prisma admin repository/session lifecycle, and preservation of pre-existing catalog/specialist/schedule/holiday/settings/booking fixtures across the additive admin migration.

The pull-request workflow in `.github/workflows/ci.yml` creates an isolated PostgreSQL 16 service with explicit CI-only `DATABASE_URL` and `TEST_DATABASE_URL`, disables dotenv file loading, deploys the initial checked-in migration, writes temporary preservation fixtures, then deploys every remaining checked-in migration. It does not run any seed. Integration tests assert the added customer/content tables and nullable booking-account link, and verify the pre-migration catalog/specialist/schedule/holiday/settings/booking fixtures remain unchanged.

For a separately-created disposable local test database only, the manual sequence is:

```sh
DATABASE_URL="$TEST_DATABASE_URL" npm run db:deploy
npm test
```

The local implementation environment has no configured disposable PostgreSQL URL, so PostgreSQL integration tests are skipped locally; the pull-request workflow runs them against its isolated service.

## Admin management API (Phase B)

Phase B management routes use the existing AdminAuthService session guard. Reads require an authenticated administrator; writes require the exact configured Origin and the session CSRF token. Admin responses are `Cache-Control: no-store`. No Prisma migration is needed for B.2–B.4: the checked-in schema already contains `Specialist`, `SpecialistCategory`, `WorkingHour`, `WorkingBreak`, `SpecialistDayOff`, `Holiday`, `SalonSettings`, and the booking fields used by these APIs.

- `GET/POST /api/admin/specialists`, `PATCH /api/admin/specialists/:id`, `PUT /api/admin/specialists/:id/working-hours`, and day-off `POST/DELETE` manage the persisted specialist records. Specialist-category links accept only IDs that exist and are active; both active top-level categories and active subcategories are valid. Missing or inactive IDs are rejected. Weekly schedule writes require one entry for each weekday (0=Saturday through 6=Friday); times are integer minutes after midnight. New specialists have no working-hour rows and are unavailable to public booking until a manager saves a schedule. Profile/category/schedule changes use a database transaction. Specialist deactivation is `isActive=false`, never a hard delete.
- `GET/PUT /api/admin/booking-settings` reads/writes the global deposit configuration. `GET/POST/PATCH/DELETE /api/admin/holidays` lists and manages global salon holidays. The existing per-category deposit settings remain authoritative when configured; global changes do not rewrite category rows.
- `GET /api/admin/bookings` is paginated (default 25, max 100) and can filter by date, status, specialist, and customer ID; `GET /api/admin/bookings/:id` gives authorized detail. `PATCH /api/admin/bookings/:id/status` accepts only `status` and the caller's `expectedStatus` snapshot. Allowed transitions: `pending → awaiting_payment | confirmed | cancelled | rejected`; `awaiting_payment → pending | confirmed | cancelled | rejected`; `confirmed → completed | cancelled | no_show`. `completed`, `cancelled`, `rejected`, and `no_show` are terminal. The server checks the expected status and uses a conditional database update, so stale or parallel changes cannot bypass the matrix. No admin API changes payment status or booking amounts, and no booking delete route exists.
- `GET /api/admin/dashboard` and `GET /api/admin/finance` are authenticated, read-only PostgreSQL reports (`Cache-Control: no-store`). Dashboard counts all bookings, date-matched bookings, pending plus awaiting-payment bookings, confirmed/completed revenue, all deposits, categories, distinct non-null booked customer IDs, and a five-row minimal recent-booking projection. Finance retains confirmed/completed revenue, all deposits, cancelled count, completed revenue by service, and a twenty-row recent-payment projection. Report queries select only fields needed by the existing UI; they do not include customer phone, email, or notes. These GET routes do not require Origin/CSRF headers; they do require an administrator session. No migration or seed is needed.

Existing management endpoints continue to serve the already-connected admin features. This backend change adds separately documented customer/CMS/lookbook/media/history APIs but does not connect those screens or copy/seed any browser data; current localStorage-backed views remain untouched. The explicit existing action for recording completed appointments in browser history remains local.

## Customer, CMS, lookbook, media, and activity APIs

Customer accounts have an independent server-side identity and cookie namespace (`linda_customer_session`); they cannot authenticate to administrator routes. Passwords use scrypt, session tokens are random and only their hashes are stored, session lifetime is eight hours, and account sessions are revoked when an administrator disables the account. Customer login and registration are limited to eight failed/attempted requests per remote address + 15 minutes in this single process; multi-instance deployments need a shared rate-limit store. No email verification or password-reset flow is implemented, so production account lifecycle requirements should be completed before public rollout.

All customer mutations require the exact configured `Origin` plus the matching `X-CSRF-Token` from `GET /api/customer/auth/session`. Registration/login require the exact Origin. Customer cookies are `HttpOnly; SameSite=Strict` and `Secure` in production. Customer responses are `Cache-Control: no-store`. Customer-facing reads always scope on the authenticated session ID; no caller-supplied customer ID is accepted for their own profile/history/booking/notification data. Pagination uses `page` (default 1) and `pageSize` (endpoint-specific default; maximum 100).

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/customer/auth/register` | Exact Origin | Register with `fullName`, `phone`, optional `email`, and a password of at least 12 chars/6 distinct chars; sets customer cookie. |
| `POST /api/customer/auth/login` | Exact Origin | Login with `identifier` (phone/email) and password; sets a new customer session. |
| `GET /api/customer/auth/session`, `POST /api/customer/auth/logout` | Session / Origin+CSRF | Read current account + session-bound CSRF token, or revoke/clear this customer session. |
| `POST /api/customer/auth/password` | Customer + Origin+CSRF | Reauthenticate, change password, and revoke other sessions. |
| `GET/PATCH /api/customer/profile` | Customer / Customer+Origin+CSRF | Read/update only the authenticated customer profile. |
| `GET /api/customer/bookings`, `/api/customer/history`, `/api/customer/notifications` | Customer | Paginated own records; historical photos are returned through owner-scoped routes. |
| `PATCH /api/customer/notifications/:id/read`, `GET /api/customer/preferences`, `PUT /api/customer/preferences/:key` | Customer+Origin+CSRF / Customer | Mark only own notification read; persist allowlisted `cinematic` and `performance` preferences. |
| `GET /api/customer/history/:id/media/:slot` | Customer | Stream a private before/after image only when linked to that customer's history. |
| `GET /api/site-configuration`, `/api/cms/sections`, `/api/cms/hero`, `/api/lookbook` | Public | Public-only CMS/lookbook views; lookbook and sections are paginated and only active rows are shown. |
| `GET /api/media/:id` | Public media only | Stream only media explicitly marked public; private media returns 404. |
| `/api/admin/site-configuration`, `/api/admin/cms/sections`, `/api/admin/cms/hero`, `/api/admin/lookbook` | Admin read; Origin+CSRF write | Persist settings/phones/social links, CMS sections/hero, lookbook entries, activation/order, and media links. |
| `/api/admin/customers`, `/api/admin/customers/:id`, `/api/admin/customers/:id/bookings`, `/api/admin/customers/:id/history` | Admin read; Origin+CSRF write | Paginated customer management and customer-specific booking/history support; deactivation revokes sessions. |
| `/api/admin/notifications`, `/api/admin/activity`, `/api/admin/media` | Admin read; Origin+CSRF write | Create/list notifications, audit entries, and media; media mutations/uploads are logged. |
| `POST/PATCH/DELETE /api/admin/media` and `/api/admin/media/:id/content` | Admin+Origin+CSRF write; admin read | Upload using JSON `{filename,mimeType,contentBase64,altText?,isPublic}`, maximum 25 MiB decoded, signature-checked image/video MIME; private admin stream and non-destructive delete-on-unreferenced only. |

Media objects are stored outside PostgreSQL under `MEDIA_STORAGE_DIR` with opaque UUID keys, SHA-256 metadata, signature checks, 0600 file permissions/0700 directory mode, and a 25 MiB limit. The storage path must be a durable private volume with encrypted-at-rest storage, backups, and monitoring; the application does not encrypt object bytes itself or configure cloud object storage. Public content may reference only media flagged public; historical customer images must remain private. `MediaUsage` rows and relational foreign keys prevent deleting linked media. A file is restored if the database deletion fails. The upload endpoint accepts JSON base64 (approximately 35 MiB HTTP body limit), not multipart.

## LocalStorage inventory and migration boundary

The full source-level key/shape/read-write/relationship inventory is in [`docs/persistence-inventory.md`](docs/persistence-inventory.md). This backend work does not read, rewrite, clear, migrate, or disable browser localStorage, and does not connect the existing frontend CMS/customer/history/media views to the new routes. No business data or seeded customer rows were created. Current browser records remain browser-only until a separately approved client migration is designed. Existing guest bookings are not matched to customer accounts by phone/name; `Booking.customerProfileId` is nullable and only new future explicitly-associated flows may populate it. The migration adds the table/columns/indexes/constraints only; it preserves existing catalog, price, specialist, schedule, booking, reservation, and settings rows.

## Existing backend and deployment cautions

- Frontend admin sign-in checks the server session; localStorage roles do not grant admin access. The new customer-account APIs are not wired into frontend flows; the existing guest booking flow remains public.
- The new management endpoints are backend-only and must not be mistaken for a frontend data migration. Every state-changing admin/customer route uses the corresponding reusable session guard and CSRF policy.
- The unauthenticated guest booking endpoint remains public by design and still has no distributed abuse limiter. Add shared rate limiting before public, high-volume deployment.
- Do not mark a booking paid or integrate a payment callback without a separately verified payment-provider design. No payment endpoint or gateway is included.
- PostgreSQL integration tests are skipped in this sandbox because no disposable `TEST_DATABASE_URL` is configured. The PR workflow run [49050263839](https://github.com/mikhailhor/salon2/actions/runs/49050263839) completed successfully against its isolated PostgreSQL service, including migrations, real Prisma persistence tests, Prisma Client generation, and both production builds. No local database was used.
