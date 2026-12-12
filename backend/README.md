# Salon2 backend (Phase 1)

Separate Node.js/TypeScript API: Fastify 5, Prisma 7, PostgreSQL 16. The existing frontend is deliberately not modified or connected. No authentication or payment integration is included.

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

The API listens on `http://127.0.0.1:4000` by default. `GET /health` checks the database connection. The server binds to loopback for local development; deployments that require access from outside the host or container must explicitly configure `HOST=0.0.0.0` in their environment. To stop PostgreSQL, run `docker compose down`; its named volume remains. To remove the local database volume deliberately, run `docker compose down -v` (this deletes local database data).

`db:seed` imports only the project’s already-existing `seedCategories()`, `seedSpecialists()`, and `seedSettings()` values from `../src/lib/seed.ts`; it does not create customers or bookings and does not overwrite existing rows. No new business names, prices, staff, hours, or deposit percentages are fabricated. If there are edits in a browser’s localStorage, this backend does not import them. Keep `.env` local and replace Docker-only values before any non-local deployment.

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

The API tests use an in-memory repository with clearly test-only fixtures so they run without credentials or a database. They cover route contracts, price/deposit calculation, unpaid/awaiting-payment state, invalid request rejection, interval overlap, and simultaneous conflicting requests. A real PostgreSQL advisory-lock integration test runs when `TEST_DATABASE_URL` is set; it creates and removes uniquely named test records, so use only a disposable test database. Apply migrations to it before running that test, for example:

```sh
DATABASE_URL="$TEST_DATABASE_URL" npm run db:deploy
npm test
```

No PostgreSQL server or Docker executable was available in the implementation environment, so the real-PostgreSQL integration test was skipped here.

## Phase 1 scope / deployment cautions

- No frontend requests were changed; the frontend continues to use its current localStorage data until a later integration phase.
- No API authentication/authorization, payment, customer account endpoint, CORS allowlist, or rate limiting is included. The booking endpoint is unauthenticated by design for this phase; protect it before public deployment.
- The repository has no database management endpoints for editing categories, services, specialists, hours, holidays, or settings. The included seed imports the current source data once; subsequent management is via controlled database operations until a later admin API phase.
