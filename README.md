# GameOn

GameOn lets players find fictional Pune venues for badminton, cricket, football, tennis, basketball and pickleball, reserve a time through simulated checkout, and manage their bookings. The Express API stores confirmed reservations in PostgreSQL. See [the architecture](docs/architecture.md) for the design and [development instructions](instructions.md) for future changes.

## Run locally with one command

From the GameOn root folder, use Node.js 22.12+ and npm.

```sh
npm run dev
```

Open [GameOn](http://127.0.0.1:5173) when Vite and the API are ready. Press **Ctrl+C** to stop the stack. Run the same command again to resume.

The first run installs missing workspace dependencies and initializes a private PostgreSQL 17 cluster on `127.0.0.1:55432`. Every launch applies pending migrations, seeds the demo venues, and starts Express on port 3000 and Vite on port 5173. The ignored `.gameon/` directory holds the database and its generated password. Keep it to preserve your bookings.

### Use an existing database

Set `DATABASE_URL` in the root `.env` or your shell to use a running PostgreSQL server instead. The launcher applies migrations and demo seeds to loopback connections (`localhost`, `127.0.0.1`, or `::1`). Use a dedicated development database with permission to enable `btree_gist`. For other hosts, prepare the database separately with `npm run db:migrate` and optionally `npm run db:seed`.

### Run with Docker Compose

```sh
docker compose up --build
```

Compose starts PostgreSQL 17, applies the migrations and seeds the demo catalog through the API service, and starts the React dev server. Open [GameOn](http://127.0.0.1:5173). The [API readiness endpoint](http://127.0.0.1:3000/api/ready) reports when the schema is available.

## Project layout and checks

| Path or command | Purpose |
| --- | --- |
| `apps/web` | React, Vite, Tailwind CSS, shadcn/ui button, TanStack Query, and React Hook Form. |
| `apps/api` | Express, TypeScript, `pg`, and Zod. |
| `db/migrations` | Versioned PostgreSQL schema, including the exclusion constraint for overlapping bookings. |
| `npm run typecheck` | Check both TypeScript applications. |
| `npm run build` | Build the API and web application. |

## Catalog API

- `GET /api/health` checks the API process.
- `GET /api/ready` checks PostgreSQL and the presence of the booking schema.
- `GET /api/venues` lists demo venues, with optional `sport`, `q`, `city`, and `maxHourlyPriceMinor` filters. Send prices in paise.
- `GET /api/venues/:id` returns venue details.
- `GET /api/venues/:id/courts` returns court prices and operating hours. Use the same lowercase `sport` value on both catalog requests. Both default to `badminton`. Weekdays run from `0` for Sunday to `6` for Saturday.

## Reservations

The mini-map uses OpenStreetMap tiles and fictional pins within Pune neighbourhoods. Each court keeps its own coordinates. Demo bookings share the database across browser sessions.

1. Request `GET /api/courts/:id/availability?date=YYYY-MM-DD` with a date in the venue's time zone. The response lists future start and end instants, duration, amount in paise, and availability. Starts fall every 30 minutes from opening. Choose 60, 90, or 120 minutes.
2. Call `POST /api/session` to create or reuse a 30-day demo identity. Send the returned HTTP-only cookie on booking requests.
3. Send `POST /api/bookings` with JSON fields `courtId`, `startAt`, and `endAt` from the chosen slot and a unique `Idempotency-Key` header. Use the same key and payload to retry an interrupted request. The server computes the amount and returns the confirmed booking with HTTP 201.
4. On HTTP 409 with `SLOT_UNAVAILABLE`, refresh availability and select another start. A new selection needs a new key.

## My Bookings

Open **My Bookings** in the same browser to see reservations for all six sports. The demo cookie identifies the player for 30 days. Clearing it or switching browsers starts a separate history.

- **Upcoming** shows future bookings in start order. Choose **Reschedule** to change the date, time or duration on the same court or pitch. Confirm the updated total to save. A conflict leaves your original time reserved.
- Choose **Cancel booking**, then **Confirm cancellation** to release the time. **Keep booking** exits either change without saving.
- Changes close at the scheduled start. Sessions in progress stay under **Upcoming** until they end. **Completed** and **Cancelled** show read-only history, latest scheduled start first.

See the [booking endpoints](docs/architecture.md#rest-api) for request details.

## Integration tests

Run `TEST_DATABASE_URL=postgresql://... npm test` against a dedicated PostgreSQL test database with `btree_gist` enabled and permission to create schemas. Tests use a temporary schema, independent player sessions and concurrent requests.
