# GameOn architecture

GameOn is a web app for booking badminton, cricket, football, tennis, basketball and pickleball venues. The MVP lets players search fictional venues, compare pricing and amenities, check availability, reserve a court through simulated checkout, and view, reschedule, or cancel their own bookings. The design uses one Express API and one PostgreSQL database. [GameOn project reference in Dot](codex://threads/6b2a79d9-75d8-83e8-a842-ff4c70d87078?hostId=durable)

## System overview

```mermaid
flowchart LR
    Player[Player] --> Web[React web app]
    Web -->|HTTPS and JSON| API[Express REST API]
    subgraph Backend[Single Node.js deployment]
        API --> Session[Demo sessions]
        API --> Catalog[Venue catalog]
        API --> Availability[Availability]
        API --> Booking[Booking management]
    end
    Session --> DB[(PostgreSQL)]
    Catalog --> DB
    Availability --> DB
    Booking -->|Transactions and exclusion constraint| DB
```

| Component | Responsibility |
| --- | --- |
| React, TypeScript, Vite | Venue discovery and details, date and time selection, checkout, and My Bookings. Use Tailwind CSS and shadcn/ui for UI, TanStack Query for server state, and React Hook Form with Zod for form validation. |
| Express, Node.js, TypeScript | Validate requests, resolve the demo identity, enforce booking ownership, compute availability and pricing, and run reservation transactions. Organize the API as a modular monolith. |
| PostgreSQL, `pg`, SQL migrations | Store venues, schedules, bookings, and mutation history. Enforce the rule that two confirmed reservations for the same court cannot overlap. |

## Data model

```mermaid
erDiagram
    USERS ||--o{ BOOKINGS : makes
    USERS ||--o{ IDEMPOTENCY_KEYS : scopes
    VENUES ||--o{ COURTS : contains
    COURTS ||--o{ OPERATING_HOURS : defines
    COURTS ||--o{ BOOKINGS : receives
    BOOKINGS ||--o{ BOOKING_HISTORY : records
```

| Table | What it stores |
| --- | --- |
| `users` | Server-issued demo identities, session token hashes, and expiration times. |
| `venues` | Name, address, city, IANA time zone, images, and amenities. |
| `courts` | Venue, court name, sport, hourly price in integer minor currency units, and optional latitude and longitude for the mini-map. |
| `operating_hours` | Court opening and closing times by weekday in the venue’s local time. |
| `bookings` | Player, court, start and end as `timestamptz`, status, and the amount and currency calculated by the server. |
| `booking_history` | Confirmation, reschedule, and cancellation events with the relevant prior and new values. |
| `idempotency_keys` | Unique player and key pair, operation and request fingerprint, and the response to replay. |

Use `confirmed` and `cancelled` as stored booking statuses. Derive the upcoming and completed views from the booking timestamps. Convert a requested calendar date to venue-local opening windows, then calculate availability and validate requests using absolute instants. Display returned times in the venue’s time zone. Use `date-fns` and `date-fns-tz` for calendar and display logic.

## Availability and reservations

1. A player selects a sport, venue, court or pitch, and venue-local date. The API generates future starts every 30 minutes from opening for durations of 60, 90, and 120 minutes. It returns the price and availability of each interval that fits within operating hours. The client disables intervals that overlap confirmed bookings.
2. At checkout, the client sends the court, requested interval, and an `Idempotency-Key`. The API validates the interval, future start, duration, and operating hours, then computes the price. The availability response reflects what was free when it was fetched. The database decides whether the reservation can commit.
3. The API saves the reservation and its history in one transaction. If two valid requests overlap on the same court, one commits and the other returns `409 SLOT_UNAVAILABLE`. The client refreshes availability so the player can choose another time.

### Preventing overlapping reservations

Add a named GiST exclusion constraint for confirmed bookings. A half-open range `[start, end)` lets a booking start at the exact instant the previous one ends. Require `court_id`, `start_at`, `end_at`, and `status` to be non-null in the table definition. [PostgreSQL range constraints](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT) · [PostgreSQL CREATE TABLE](https://www.postgresql.org/docs/current/sql-createtable.html)

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE bookings
    ADD CONSTRAINT bookings_valid_interval CHECK (
        isfinite(start_at) AND isfinite(end_at) AND start_at < end_at
    ),
    ADD CONSTRAINT bookings_no_overlapping_confirmed_slots
    EXCLUDE USING gist (
        court_id WITH =,
        tstzrange(start_at, end_at, '[)') WITH &&
    ) WHERE (status = 'confirmed');
```

Map PostgreSQL error `23P01` from this named constraint to `409 SLOT_UNAVAILABLE`. The constraint permits overlapping times on different courts and frees the interval when a cancellation commits. [PostgreSQL error codes](https://www.postgresql.org/docs/current/errcodes-appendix.html)

### My Bookings

The catalog uses the selected sport for rates, venue counts, available courts or pitches, equipment artwork and theme. Store all playing spaces in `courts`. Include sport in both catalog query keys. My Bookings spans all sports for the session. Refresh the booking list and availability caches after each change.

The API derives `phase` using PostgreSQL time. A cancelled booking stays `cancelled`. A confirmed booking is `upcoming` before its start, `in_progress` until its end, and `completed` thereafter. The Upcoming tab includes sessions in progress with a read-only label. Only confirmed bookings strictly before their start are editable.

### Rescheduling, cancellation, and retries

- **Reschedule.** Lock the owned booking row, confirm it is eligible for changes, revalidate the proposed interval, and update the existing booking and its history in one transaction. If the new interval conflicts, roll back the update so the original time remains reserved.
- **Cancel.** Lock the owned booking row and mark it cancelled in the same transaction as the history event. A concurrent reschedule or cancellation must recheck the state after acquiring the row lock.
- **Retry.** Claim the idempotency key with a unique database insert scoped to the demo user. Store the result with the mutation so a retry after an ambiguous timeout can replay the original response. A matching key and payload replay that response. A matching key with a different operation or payload returns `409 IDEMPOTENCY_KEY_REUSED`. Use a savepoint around the booking mutation when persisting a slot-conflict response so the booking change rolls back while the response remains replayable.
- **Concurrent writes.** Overlapping inserts can deadlock before PostgreSQL reports the exclusion violation. On `40P01`, roll back and retry the complete transaction with the same idempotency key and a bounded retry limit. Return `409 SLOT_UNAVAILABLE` when the named exclusion constraint rejects the retried write. [PostgreSQL transaction retry guidance](https://www.postgresql.org/docs/17/mvcc-serialization-failure-handling.html)

## REST API

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/venues` | Filter by sport, search text, city and maximum hourly rate. |
| GET | `/api/venues/:id` | Retrieve venue details, images, and amenities. |
| GET | `/api/venues/:id/courts` | List courts, rates and operating hours for a sport. |
| GET | `/api/courts/:id/availability?date=YYYY-MM-DD` | Return intervals and availability for the venue-local date. Pass `excludeBookingId` to ignore the player’s own booking on this court when moving it. |
| POST | `/api/session` | Create or reuse a 30-day demo session with an HTTP-only cookie. |
| POST | `/api/bookings` | Confirm a reservation and return `201` with the stored booking. |
| GET | `/api/bookings/me` | List the current player’s bookings with phase, venue, court and sport. |
| GET | `/api/bookings/:id` | Retrieve an owned booking. |
| PATCH | `/api/bookings/:id/reschedule` | Move an eligible booking to another interval and return the updated booking. |
| POST | `/api/bookings/:id/cancel` | Cancel an eligible booking and return the updated booking. |

Both catalog lists take an optional lowercase `sport` query parameter and default to `badminton`. Booking writes require an `Idempotency-Key` header. Send `startAt` and `endAt` with explicit offsets for a reschedule. The court stays fixed and the server recalculates the amount. Cancellation needs no new interval. The web app sends the original `{ startAt, endAt }` in the optional `expected` field on both changes. Check it after locking and return `409 BOOKING_CHANGED` if another edit replaced that interval.

Resolve the user from the server-issued demo session. Scope booking reads and writes to that identity. Return `400` for malformed input, `401` for a missing or expired session on booking routes, `403` for a booking owned by another player, `404` for a missing resource, `409` for a slot, state, or idempotency conflict, and `422` when a valid request fails a scheduling rule. Include an error code the client can use to show the appropriate recovery action.

## Deployment and verification

- **Local development.** Run `npm run dev` from the root to launch a persistent local PostgreSQL 17 cluster, apply migrations, seed demo venues, and start Express and Vite. A configured `DATABASE_URL` selects an existing server. Docker Compose provides a separate containerized setup.
- **Public demo.** Target a no-cost setup with Cloudflare Static Assets for the web app, Render for the API, and Neon for PostgreSQL. Neon supports the required `btree_gist` extension. The Render free service can cold-start, so keep a static portfolio walkthrough available. [Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/) · [Render free services](https://render.com/docs/free) · [Neon PostgreSQL extensions](https://neon.com/docs/extensions/pg-extensions)
- **CI.** Use GitHub Actions for type checks, Vitest unit tests, Supertest API integration tests, and a Playwright browser test for discovery through booking management. Run migration and reservation tests against real PostgreSQL.

| Acceptance test | Expected result |
| --- | --- |
| Submit overlapping requests for the same court over separate database connections | One `201`, one `409`, and one confirmed booking. |
| Book adjacent intervals or the same interval on different courts | Both reservations succeed. |
| Repeat a booking request with the same key and payload | The API returns the original booking and saves one reservation. |
| Cancel, then reserve the same interval | The new reservation succeeds after cancellation commits. |
| Reschedule into an occupied interval | The response is `409`, and the original interval stays reserved. |
| Request a booking outside operating hours or edit another player’s booking | The API rejects the request and leaves booking data intact. |
| Check availability across a venue-local date boundary | The returned intervals match the venue’s operating hours. |

## After the MVP

Merchant tools and custom pricing come after the player booking flow. Temporary holds and expiry, reminders, calendar export, and additional sports can build on the same reservation model.
