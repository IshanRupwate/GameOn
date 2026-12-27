import { Router, type RequestHandler } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { execute, missingBooking, unknownCourt } from "./booking-actions.js";
import { availability } from "./schedule.js";
import { sessionUser, startSession } from "./sessions.js";

const instant = z.iso.datetime({ offset: true })
  .refine((value) => !/\.\d{4}/.test(value) && Number.isFinite(Date.parse(value)))
  .transform((value) => new Date(value));
const uuid = z.uuid().toLowerCase();
const interval = z.strictObject({ startAt: instant, endAt: instant });
const reservation = interval.extend({ courtId: uuid });
const reschedule = interval.extend({ expected: interval.optional() });
const cancel = z.strictObject({ expected: interval.optional() });
const keySchema = z.string().trim().min(1).max(255);
const sessionError = { error: { code: "SESSION_REQUIRED", message: "Start a demo session to book." } };
const invalid = { error: { code: "INVALID_BOOKING", message: "Supply a valid booking and idempotency key." } };

export function createBookingRouter(db: Pool) {
  const router = Router();

  router.post("/session", (request, response) => startSession(db, request, response));

  router.get("/courts/:id/availability", async (request, response) => {
    const id = uuid.safeParse(request.params.id);
    const date = z.iso.date().refine((value) => !value.startsWith("0000")).safeParse(request.query.date);
    const exclude = uuid.optional().safeParse(request.query.excludeBookingId);
    if (!id.success || !date.success || !exclude.success) {
      response.status(400).json({ error: { code: "INVALID_QUERY", message: "Check the court, booking and YYYY-MM-DD date." } });
      return;
    }
    if (exclude.data) {
      const userId = await sessionUser(db, request);
      if (!userId) return void response.status(401).json(sessionError);
      const owned = await db.query(
        "SELECT 1 FROM bookings WHERE id = $1 AND user_id = $2 AND court_id = $3",
        [exclude.data, userId, id.data],
      );
      if (!owned.rowCount) {
        response.status(403).json({ error: { code: "BOOKING_FORBIDDEN", message: "Choose your booking on this court." } });
        return;
      }
    }
    const result = await availability(db, id.data, date.data, exclude.data);
    if (!result) return void response.status(unknownCourt.status).json(unknownCourt.body);
    response.set("Cache-Control", "no-store").json(result);
  });

  router.use("/bookings", async (request, response, next) => {
    response.set("Cache-Control", "no-store");
    const userId = await sessionUser(db, request);
    if (!userId) return void response.status(401).json(sessionError);
    response.locals.userId = userId;
    next();
  });

  const read: RequestHandler = async (request, response) => {
    const id = uuid.optional().safeParse(request.params.id);
    if (!id.success) {
      response.status(400).json({ error: { code: "INVALID_ID", message: "Supply a valid booking ID." } });
      return;
    }
    const { rows } = await db.query(
      `SELECT b.id, b.court_id AS "courtId", b.start_at AS "startAt", b.end_at AS "endAt",
              b.amount_minor AS "amountMinor", b.currency, b.status,
              CASE WHEN b.status = 'cancelled' THEN 'cancelled'
                   WHEN b.end_at <= now() THEN 'completed'
                   WHEN b.start_at <= now() THEN 'in_progress'
                   ELSE 'upcoming' END AS phase,
              json_build_object('id', c.id, 'name', c.name, 'sport', c.sport,
                'latitude', c.latitude, 'longitude', c.longitude, 'hourlyPriceMinor', c.hourly_price_minor) AS court,
              json_build_object('name', v.name, 'address', v.address, 'city', v.city, 'timezone', v.timezone) AS venue
       FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
       WHERE b.user_id = $1 AND ($2::uuid IS NULL OR b.id = $2)
       ORDER BY b.start_at, b.id`,
      [response.locals.userId, id.data],
    );
    if (id.data && !rows.length) {
      const error = await missingBooking(db, id.data);
      response.status(error.status).json(error.body);
      return;
    }
    response.json(id.data ? { booking: rows[0] } : { bookings: rows });
  };
  router.get("/bookings/me", read);
  router.get("/bookings/:id", read);

  router.post("/bookings", async (request, response) => {
    const key = keySchema.safeParse(request.get("Idempotency-Key"));
    const input = reservation.safeParse(request.body);
    if (!input.success || !key.success) return void response.status(400).json(invalid);
    const result = await execute(db, response.locals.userId, key.data, { operation: "create", input: input.data });
    response.status(result.status).json(result.body);
  });

  router.patch("/bookings/:id/reschedule", async (request, response) => {
    const key = keySchema.safeParse(request.get("Idempotency-Key"));
    const id = uuid.safeParse(request.params.id);
    const body = reschedule.safeParse(request.body);
    if (!body.success || !key.success || !id.success) return void response.status(400).json(invalid);
    const { expected, ...input } = body.data;
    const result = await execute(db, response.locals.userId, key.data, {
      operation: "reschedule", id: id.data, input, expected,
    });
    response.status(result.status).json(result.body);
  });

  router.post("/bookings/:id/cancel", async (request, response) => {
    const key = keySchema.safeParse(request.get("Idempotency-Key"));
    const id = uuid.safeParse(request.params.id);
    const body = cancel.safeParse(request.body === undefined ? {} : request.body);
    if (!body.success || !key.success || !id.success) return void response.status(400).json(invalid);
    const result = await execute(db, response.locals.userId, key.data, {
      operation: "cancel", id: id.data, expected: body.data.expected,
    });
    response.status(result.status).json(result.body);
  });

  return router;
}
