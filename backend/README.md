# Salon2 backend (Phase 1)

Separate Node.js/TypeScript API: Fastify 5, Prisma 7, PostgreSQL 16. The existing booking flow remains public and guest-compatible. The admin sign-in now uses server-backed authentication; catalog/settings management endpoints are intentionally deferred to Phase B. No payment integration is included.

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

The API listens on port `4000` and defaults to loopback (`HOST=127.0.0.1`). External network binding is available only when explicitly configured with `HOST=0.0.0.0`. `GET /health` checks the database connection. To stop PostgreSQL, run `docker compose down`; its named volume remains. To remove the local database volume deliberately, run `docker compose down -v` (this deletes local database data). Do not apply migrations to a database until its identity and disposable/production role are confirmed.

Admin sign-in requires runtime-only `ADMIN_BOOTSTRAP_USERNAME`, `ADMIN_BOOTSTRAP_PASSWORD`, and `ADMIN_ALLOWED_ORIGINS` configuration. The bootstrap username must be 3–64 lowercase letters/digits/dot/underscore/hyphen after normalization; the password must be at least 16 characters with at least 8 distinct characters. Set `ADMIN_ALLOWED_ORIGINS` to a comma-separated list of exact origins (scheme + host + optional port; no paths or wildcards), e.g. the exact local frontend origin used by your browser. Never commit these values or put a bootstrap password in source control. On startup, the backend creates the initial account only if none exists; the password is hashed with Node scrypt before storage. The bootstrap variables are removed from the running process environment after the attempt. Remove them from the deployment environment after initial provisioning; subsequent starts do not change an existing account. A missing origin allowlist fails closed for login and admin mutations.

`db:seed` imports only the project’s already-existing `seedCategories()`, `seedSpecialists()`, and `seedSettings()` values from `../src/lib/seed.ts`; it does not create customers or bookings and does not overwrite existing rows. No new business names, prices, staff, hours, or deposit percentages are fabricated. If there are edits in a browser’s localStorage, this backend does not import them. Keep `.env` local and replace Docker-only values before any non-local deployment.

The checked-in `20261213000000_admin_auth` migration is additive: it creates only administrator and session tables and does not seed, reset, or rewrite business records. Prisma Client generation is required after schema changes. Before applying it, verify `DATABASE_URL` points to the intended database; never use a development/production URL as an integration-test target.

### Admin authentication

Administrator passwords are hashed with Node’s memory-hard `scrypt` (N=32768, r=8, p=1, random per-password salt); no password or client-side role grants administrator access. Session credentials are 32-byte cryptographically random tokens delivered only in an HttpOnly cookie. PostgreSQL stores only SHA-256 hashes of session tokens. The stable CSRF token is HMAC-derived from its HttpOnly session token, bound to that session, and not stored in PostgreSQL; repeated session reads across tabs do not rotate or invalidate it. Sessions expire after eight hours, are rotated at login, and are revoked at logout. State-changing admin routes can use the reusable `createAdminGuard` with exact-Origin and CSRF checks. Login permits eight failed attempts per `(remote address, normalized username)` per 15-minute window in this single process; failed customer identifiers use separate buckets. Use a shared limiter/store before multi-instance deployment. No CORS wildcard is enabled.

Customer registration/login remains a separate local browser flow and is not an administrator identity system. Existing localStorage data is not migrated or deleted. The demo admin credential was removed from the interface and new in-memory seed; pre-existing browser storage may still contain old records, but those cannot establish an admin session.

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

The pull-request workflow in `.github/workflows/ci.yml` creates an isolated PostgreSQL 16 service with explicit CI-only `DATABASE_URL` and `TEST_DATABASE_URL`, disables dotenv file loading, deploys the initial checked-in migration with `prisma migrate deploy`, writes temporary preservation fixtures, then deploys the remaining checked-in migrations with `prisma migrate deploy`. It does not run any seed. The integration test asserts the final schema contains only the two additive admin tables beyond the initial application schema and that the pre-migration business fixtures are unchanged.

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

The management UI requests these records from the backend and updates its in-memory view only after successful responses. The legacy localStorage-backed CMS, lookbook, media library, customers, and customer history remain outside this migration; no background transfer or seed is run. The explicit existing action for recording completed appointments in customer history remains a separate local action after the backend status update succeeds.

## Phase A scope / deployment cautions

- Frontend admin sign-in now checks this server session; localStorage roles do not grant admin access. Customer account data and the public guest booking flow remain local/public as before.
- This phase implements authentication only. The existing management UI still uses its current local data until the dependent Phase B API is implemented; do not treat this frontend gate as authorization for any future endpoint. Every new management route must use the reusable server guard and CSRF policy.
- The unauthenticated guest booking endpoint remains public by design and still has no distributed abuse limiter. Add shared rate limiting before public, high-volume deployment.
- Do not mark a booking paid or integrate a payment callback without a separately verified payment-provider design. No payment endpoint or gateway is included.
- PostgreSQL integration tests are skipped in this sandbox because no disposable `TEST_DATABASE_URL` is configured. The PR workflow run [49050263839](https://github.com/mikhailhor/salon2/actions/runs/49050263839) completed successfully against its isolated PostgreSQL service, including migrations, real Prisma persistence tests, Prisma Client generation, and both production builds. No local database was used.
