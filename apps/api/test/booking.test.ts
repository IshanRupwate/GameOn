import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createApp } from "../src/app.js";

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error("Set TEST_DATABASE_URL to a dedicated migrated PostgreSQL test database.");

const schema = "test_" + randomUUID().replaceAll("-", "");
const db = new Pool({ connectionString, options: `-c search_path=${schema},public` });
const app = createApp(db);
const first = request.agent(app);
const second = request.agent(app);
let courtId: string;
let otherId: string;
const day = "2099-06-17";

beforeAll(async () => {
  await db.query(`CREATE SCHEMA ${schema}`);
  const migrations = new URL("../../../db/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
    await db.query(await readFile(new URL(file, migrations), "utf8"));
  }
  const seed = await readFile(new URL("../seed.sql", migrations), "utf8");
  await db.query(seed);
  await db.query(seed);
  const { rows } = await db.query("SELECT id FROM courts WHERE sport = 'badminton' AND name = 'Court 1' ORDER BY hourly_price_minor");
  courtId = rows[0].id;
  otherId = rows[1].id;
  await first.post("/api/session").expect(204);
  await second.post("/api/session").expect(204);
});

afterAll(async () => {
  try {
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  } finally {
    await db.end();
  }
});

function details(from: string, to: string, court = courtId) {
  return { courtId: court, startAt: day + "T" + from + ":00+05:30", endAt: day + "T" + to + ":00+05:30" };
}

function book(player: typeof first, times: ReturnType<typeof details>, key: string = randomUUID()) {
  return player.post("/api/bookings").set("Idempotency-Key", key).send(times);
}

function schedule(date = day) {
  return request(app).get(`/api/courts/${courtId}/availability`).query({ date });
}

test("exposes venue-local half-hour starts and server prices through closing time", async () => {
  const { body } = await schedule().expect(200);
  expect(body.timezone).toBe("Asia/Kolkata");
  expect(body.slots[0]).toMatchObject({ startAt: day + "T00:30:00.000Z", minutes: 60, amountMinor: 35000 });
  expect(body.slots.at(-1).endAt).toBe(day + "T16:30:00.000Z");
  await schedule("2099-02-29").expect(400);
  expect((await schedule("2001-01-01")).body.slots).toEqual([]);
});

test("two overlapping requests yield one confirmation, one replayable conflict, and one history event", async () => {
  const a = details("10:00", "11:00");
  const b = details("10:30", "11:30");
  const calls = () => Promise.all([book(first, a, "a"), book(second, b, "b")]);
  const results = await calls();
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.body.error.code).toBe("SLOT_UNAVAILABLE");
  expect((await calls()).map((r) => r.body)).toEqual(results.map((r) => r.body));
  const id = results.find((r) => r.status === 201)?.body.booking.id;
  const { rows } = await db.query("SELECT * FROM booking_history WHERE booking_id = $1", [id]);
  expect(rows).toHaveLength(1);
  const { body } = await schedule();
  expect(body.slots).toContainEqual(expect.objectContaining({
    startAt: day + "T05:00:00.000Z", minutes: 60, available: false,
  }));
  await book(first, b, "a").expect(409, /IDEMPOTENCY_KEY_REUSED/);
});

test("retries charge once, adjacent times and different courts are independent", async () => {
  const times = details("14:00", "15:30");
  const [a, b] = await Promise.all([book(first, times, "same"), book(first, times, "same")]);
  expect(a.status).toBe(201);
  expect(b.body).toEqual(a.body);
  expect(a.body.booking.amountMinor).toBe(52500);
  await book(first, details("15:30", "16:30")).expect(201);
  await book(second, details("14:00", "15:30", otherId)).expect(201);
  await db.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [a.body.booking.id]);
  await book(second, times).expect(201);
});

test("rejects invalid sessions, forged amounts, invalid times and missing keys", async () => {
  const times = details("12:00", "13:00");
  await request(app).post("/api/bookings").send(times).expect(401);
  await first.post("/api/bookings").send(times).expect(400);
  await first.post("/api/bookings").set("Idempotency-Key", "test").send({ ...times, amountMinor: 1 }).expect(400);
  await book(first, details("12:15", "13:15")).expect(422);
  await book(first, details("12:00", "12:30")).expect(422);
  await book(first, details("21:30", "22:30")).expect(422);
  await book(first, { ...times, startAt: "2001-01-01T09:00:00Z", endAt: "2001-01-01T10:00:00Z" }).expect(422);
});

function move(id: string, from: string, to: string, key: string = randomUUID()) {
  const { startAt, endAt } = details(from, to);
  return first.patch("/api/bookings/" + id + "/reschedule").set("Idempotency-Key", key).send({ startAt, endAt });
}

test("only the player can list, inspect, exclude or modify a booking", async () => {
  await request(app).get("/api/bookings/me").expect(401);
  const { body: { booking } } = await book(first, details("06:00", "07:00")).expect(201);
  const url = "/api/bookings/" + booking.id;
  const { body } = await first.get(url).expect(200);
  expect(body.booking).toMatchObject({
    ...booking, phase: "upcoming", court: { sport: "badminton" }, venue: { timezone: "Asia/Kolkata" },
  });
  await second.get(url).expect(403);
  await first.get("/api/bookings/" + randomUUID()).expect(404);
  await second.post(url + "/cancel").set("Idempotency-Key", randomUUID()).expect(403);
  await second.patch(url + "/reschedule").set("Idempotency-Key", randomUUID())
    .send({ startAt: booking.startAt, endAt: booking.endAt }).expect(403);
  const list = await second.get("/api/bookings/me").expect(200);
  expect(list.body.bookings).not.toContainEqual(expect.objectContaining({ id: booking.id }));
  const query = { date: day, excludeBookingId: booking.id };
  const availability = "/api/courts/" + courtId + "/availability";
  await second.get(availability).query(query).expect(403);
  expect((await first.get(availability).query(query)).body.slots[0].available).toBe(true);
  expect((await schedule()).body.slots[0].available).toBe(false);
});

test("a conflict keeps the original time, then an overlapping move reprices once and cancellation frees it", async () => {
  const { body: { booking } } = await book(first, details("17:00", "18:00")).expect(201);
  const id = booking.id;
  await book(second, details("19:00", "20:00")).expect(201);
  await move(id, "18:30", "19:30", "busy").expect(409, /SLOT_UNAVAILABLE/);
  await move(id, "18:30", "19:30", "busy").expect(409, /SLOT_UNAVAILABLE/);
  await move(id, "17:00", "18:00").expect(422);
  await move(id, "17:15", "18:15").expect(422);
  await book(second, details("17:00", "18:00")).expect(409);
  const moved = await move(id, "17:30", "19:00", "move").expect(200);
  expect(moved.body.booking).toMatchObject({ id, amountMinor: 52500 });
  expect((await move(id, "17:30", "19:00", "move")).body).toEqual(moved.body);
  const cancel = (key: string) => first.post("/api/bookings/" + id + "/cancel").set("Idempotency-Key", key);
  await cancel("move").expect(409, /IDEMPOTENCY_KEY_REUSED/);
  await cancel("cancel").expect(200);
  await cancel("cancel").expect(200);
  await cancel("another").expect(409);
  await move(id, "20:00", "21:00").expect(409);
  await book(second, details("17:30", "19:00")).expect(201);
  const { rows } = await db.query("SELECT * FROM booking_history WHERE booking_id = $1 ORDER BY id", [id]);
  expect(rows.map((row) => row.action)).toEqual(["confirmed", "rescheduled", "cancelled"]);
  expect(rows[1].previous_state).toEqual(booking);
  expect(rows[2].previous_state).toEqual(moved.body.booking);
  const list = await first.get("/api/bookings/me").expect(200);
  expect(list.body.bookings).toContainEqual(expect.objectContaining({ id, phase: "cancelled" }));
});

test("finished and in-progress bookings are read only", async () => {
  for (const [phase, hours] of [["completed", 2], ["in_progress", 0.5]] as const) {
    const { body: { booking } } = await book(first, details("08:00", "09:00", otherId)).expect(201);
    await db.query(`UPDATE bookings SET start_at = now() - $2 * interval '1 hour',
                    end_at = now() - $2 * interval '1 hour' + interval '1 hour' WHERE id = $1`, [booking.id, hours]);
    const list = await first.get("/api/bookings/me").expect(200);
    expect(list.body.bookings).toContainEqual(expect.objectContaining({ id: booking.id, phase }));
    await first.post("/api/bookings/" + booking.id + "/cancel").set("Idempotency-Key", randomUUID()).expect(409);
    await move(booking.id, "12:00", "13:00").expect(409);
  }
});

test("concurrent edits with the same original interval cannot overwrite each other", async () => {
  const { body: { booking } } = await book(first, details("12:00", "13:00", otherId)).expect(201);
  const url = "/api/bookings/" + booking.id;
  const expected = { startAt: booking.startAt, endAt: booking.endAt };
  const { startAt, endAt } = details("17:00", "18:00");
  const results = await Promise.all([
    first.patch(url + "/reschedule").set("Idempotency-Key", randomUUID()).send({ startAt, endAt, expected }),
    first.post(url + "/cancel").set("Idempotency-Key", randomUUID()).send({ expected }),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  expect(results.find((result) => result.status === 409)?.body.error.code).toBe("BOOKING_CHANGED");
});

test("every sport has bookable inventory with matching prices, hours and pins", async () => {
  for (const sport of ["badminton", "cricket", "football", "tennis", "basketball", "pickleball"]) {
    const { body: { venues } } = await first.get("/api/venues").query({ sport }).expect(200);
    expect(venues).toHaveLength(3);
    expect(venues.reduce((count: number, venue: { courtCount: number }) => count + venue.courtCount, 0)).toBe(5);
    for (const venue of venues) {
      const { body: { courts } } = await first.get("/api/venues/" + venue.id + "/courts").query({ sport }).expect(200);
      expect(courts).toHaveLength(venue.courtCount);
      expect(Math.min(...courts.map((court: { hourlyPriceMinor: number }) => court.hourlyPriceMinor))).toBe(venue.fromPriceMinor);
      for (const court of courts) {
        expect(court).toMatchObject({ sport, latitude: expect.any(Number), longitude: expect.any(Number) });
        expect(court.operatingHours).toHaveLength(7);
      }
    }
    const { body: { courts } } = await first.get("/api/venues/" + venues[0].id + "/courts").query({ sport });
    await book(first, details("21:00", "22:00", courts[0].id)).expect(201);
  }
  await first.get("/api/venues?sport=unknown").expect(400);
});

test("moving across a venue-local date releases the old slot and protects the new one", async () => {
  const original = details("20:00", "21:00", otherId);
  const { body: { booking } } = await book(first, original).expect(201);
  const url = "/api/bookings/" + booking.id + "/reschedule";
  const next = { startAt: "2099-06-18T06:00:00+05:30", endAt: "2099-06-18T07:00:00+05:30" };
  await first.patch(url).send(next).expect(400);
  await first.patch(url).set("Idempotency-Key", randomUUID()).send({ ...next, courtId }).expect(400);
  await first.patch(url).set("Idempotency-Key", randomUUID()).send({ ...next, amountMinor: 1 }).expect(400);
  const moved = await first.patch(url).set("Idempotency-Key", randomUUID()).send(next).expect(200);
  expect(moved.body.booking.startAt).toBe("2099-06-18T00:30:00.000Z");
  await book(second, original).expect(201);
  await book(second, { courtId: otherId, ...next }).expect(409);
});
