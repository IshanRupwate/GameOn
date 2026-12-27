import { DatabaseError, type Pool, type PoolClient } from "pg";
import { quote, schedule } from "./schedule.js";

type Interval = { startAt: Date; endAt: Date };
type Change =
  | { operation: "create"; input: Interval & { courtId: string } }
  | { operation: "reschedule"; id: string; input: Interval; expected?: Interval }
  | { operation: "cancel"; id: string; expected?: Interval };
type Booking = Interval & {
  id: string; courtId: string; amountMinor: number; currency: string; status: "confirmed" | "cancelled";
};
type Result = { status: number; body: object };

export function failure(status: number, code: string, message: string): Result {
  return { status, body: { error: { code, message } } };
}

export const unknownCourt = failure(404, "COURT_NOT_FOUND", "Court not found.");

export async function missingBooking(db: Pool | PoolClient, id: string) {
  const exists = await db.query("SELECT 1 FROM bookings WHERE id = $1", [id]);
  return exists.rowCount
    ? failure(403, "BOOKING_FORBIDDEN", "This booking belongs to another player.")
    : failure(404, "BOOKING_NOT_FOUND", "Booking not found.");
}

const fields = `id, court_id AS "courtId", start_at AS "startAt", end_at AS "endAt",
                amount_minor AS "amountMinor", currency, status`;

function sameTime(a: Interval, b: Interval) {
  return a.startAt.getTime() === b.startAt.getTime() && a.endAt.getTime() === b.endAt.getTime();
}

async function applyChange(client: PoolClient, userId: string, change: Change): Promise<Result> {
  let previous: Booking | undefined;
  let courtId: string;
  if (change.operation === "create") {
    courtId = change.input.courtId;
  } else {
    const { rows } = await client.query<Booking>(
      `SELECT ${fields} FROM bookings WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [change.id, userId],
    );
    previous = rows[0];
    if (!previous) return missingBooking(client, change.id);
    courtId = previous.courtId;
    if (previous.status !== "confirmed" || (change.expected && !sameTime(change.expected, previous))) {
      return failure(409, "BOOKING_CHANGED", "This booking has changed. Check the latest details.");
    }
  }

  await client.query("SAVEPOINT reserve_slot");
  try {
    let booking: Booking | undefined;
    if (change.operation === "cancel") {
      const { rows } = await client.query<Booking>(
        `UPDATE bookings SET status = 'cancelled'
         WHERE id = $1 AND user_id = $2 AND start_at > clock_timestamp() RETURNING ${fields}`,
        [change.id, userId],
      );
      booking = rows[0];
    } else {
      const { startAt, endAt } = change.input;
      const day = await schedule(client, courtId, startAt);
      if (!day) return unknownCourt;
      const amount = quote(day, startAt.getTime(), endAt.getTime());
      if (amount === undefined || (previous && sameTime(previous, change.input))) {
        return failure(422, "INVALID_INTERVAL", "Choose a different future time or duration within opening hours.");
      }

      const { rows } = change.operation === "create"
        ? await client.query<Booking>(
          `INSERT INTO bookings (user_id, court_id, start_at, end_at, amount_minor)
           VALUES ($1, $2, $3, $4, $5) RETURNING ${fields}`,
          [userId, courtId, startAt, endAt, amount],
        )
        : await client.query<Booking>(
          `UPDATE bookings SET start_at = $3, end_at = $4, amount_minor = $5
           WHERE id = $1 AND user_id = $2 AND start_at > clock_timestamp() RETURNING ${fields}`,
          [change.id, userId, startAt, endAt, amount],
        );
      booking = rows[0];
    }
    if (!booking) return failure(409, "BOOKING_STARTED", "Bookings cannot be changed once play starts.");
    const action = { create: "confirmed", reschedule: "rescheduled", cancel: "cancelled" }[change.operation];
    await client.query(
      "INSERT INTO booking_history (booking_id, action, previous_state, new_state) VALUES ($1, $2, $3, $4)",
      [booking.id, action, previous ?? null, booking],
    );
    return { status: previous ? 200 : 201, body: { booking } };
  } catch (error) {
    if (!(error instanceof DatabaseError) || error.code !== "23P01" ||
        error.constraint !== "bookings_no_overlapping_confirmed_slots") throw error;
    // Keep the original interval and the key claim so retries replay the same conflict.
    await client.query("ROLLBACK TO SAVEPOINT reserve_slot");
    return failure(409, "SLOT_UNAVAILABLE", "This time is already booked. Choose another start time.");
  }
}

async function executeOnce(client: PoolClient, userId: string, key: string, change: Change) {
  const fingerprint = JSON.stringify(change.operation === "create" ? change.input : change);
  const claim = await client.query(
    `INSERT INTO idempotency_keys (user_id, key, operation, request_fingerprint)
     VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, key) DO NOTHING`,
    [userId, key, change.operation, fingerprint],
  );
  if (!claim.rowCount) {
    const { rows: [saved] } = await client.query(
      `SELECT operation, request_fingerprint, response_status, response_body
       FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
      [userId, key],
    );
    if (saved.operation !== change.operation || saved.request_fingerprint !== fingerprint) {
      return failure(409, "IDEMPOTENCY_KEY_REUSED", "Use a new key for a different reservation.");
    }
    return { status: saved.response_status, body: saved.response_body } as Result;
  }

  const result = await applyChange(client, userId, change);
  await client.query(
    `UPDATE idempotency_keys SET response_status = $3, response_body = $4
     WHERE user_id = $1 AND key = $2`,
    [userId, key, result.status, result.body],
  );
  return result;
}

export async function execute(db: Pool, userId: string, key: string, change: Change) {
  const client = await db.connect();
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      await client.query("BEGIN");
      try {
        const result = await executeOnce(client, userId, key, change);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        if (!(error instanceof DatabaseError) || error.code !== "40P01") throw error;
      }
    }
    return failure(503, "RETRY_BOOKING", "The court schedule is busy. Retry this request.");
  } finally {
    client.release();
  }
}
