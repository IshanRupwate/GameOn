import type { Pool, PoolClient } from "pg";

const minute = 60_000;
const increment = 30 * minute;
export const durations = [60, 90, 120];

type Window = { opens: Date; closes: Date };
type Court = { timezone: string; rate: number; date: string; now: Date };

export async function schedule(db: Pool | PoolClient, courtId: string, day: string | Date) {
  // A reservation supplies an instant. A calendar search supplies a venue-local date.
  const { rows: [court] } = await db.query<Court>(
    `SELECT v.timezone, c.hourly_price_minor AS rate, clock_timestamp() AS now,
            coalesce($2::date, ($3::timestamptz AT TIME ZONE v.timezone)::date)::text AS date
     FROM courts c JOIN venues v ON v.id = c.venue_id
     WHERE c.id = $1`,
    [courtId, typeof day === "string" ? day : null, day instanceof Date ? day : null],
  );
  if (!court) return;

  const { rows: windows } = await db.query<Window>(
    `SELECT ($2::date + opening_time) AT TIME ZONE $3 AS opens,
            ($2::date + closing_time) AT TIME ZONE $3 AS closes
     FROM operating_hours
     WHERE court_id = $1 AND weekday = extract(dow FROM $2::date)
     ORDER BY opening_time`,
    [courtId, court.date, court.timezone],
  );
  return { ...court, windows };
}

type Schedule = NonNullable<Awaited<ReturnType<typeof schedule>>>;

export function quote(day: Schedule, start: number, end: number) {
  const minutes = (end - start) / minute;
  if (start <= day.now.getTime() || !durations.includes(minutes)) return;

  const fits = day.windows.some(({ opens, closes }) =>
    start >= opens.getTime() && end <= closes.getTime() && (start - opens.getTime()) % increment === 0,
  );
  if (fits) return Math.round(day.rate * minutes / 60);
}

export async function availability(db: Pool, courtId: string, date: string, excludeBookingId?: string) {
  const day = await schedule(db, courtId, date);
  if (!day) return;

  const { rows: busy } = await db.query<{ start_at: Date; end_at: Date }>(
    `SELECT start_at, end_at FROM bookings
     WHERE court_id = $1 AND status = 'confirmed' AND ($4::uuid IS NULL OR id <> $4)
       AND tstzrange(start_at, end_at, '[)') &&
           tstzrange($2::date::timestamp AT TIME ZONE $3,
                     ($2::date + 1)::timestamp AT TIME ZONE $3, '[)')`,
    [courtId, date, day.timezone, excludeBookingId],
  );

  const starts = new Set<number>();
  for (const window of day.windows) {
    for (let time = window.opens.getTime(); time < window.closes.getTime(); time += increment) {
      starts.add(time);
    }
  }

  const slots = [];
  for (const start of starts) {
    for (const minutes of durations) {
      const end = start + minutes * minute;
      const amountMinor = quote(day, start, end);
      if (amountMinor === undefined) continue;
      const booked = busy.some((row) => row.start_at.getTime() < end && row.end_at.getTime() > start);
      slots.push({ startAt: new Date(start), endAt: new Date(end), minutes, amountMinor, available: !booked });
    }
  }
  return { courtId, date, timezone: day.timezone, durations, slots };
}
