import type { QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { courtSchema, locationSchema } from "./venues-api";

const interval = z.object({
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  amountMinor: z.int().nonnegative(),
});

const schedule = z.object({
  timezone: z.string(),
  durations: z.array(z.int().positive()),
  slots: z.array(interval.extend({ minutes: z.int().positive(), available: z.boolean() })),
});

const booking = interval.extend({
  id: z.uuid(),
  courtId: z.uuid(),
  status: z.enum(["confirmed", "cancelled"]),
  currency: z.literal("INR"),
});
const details = booking.extend({
  phase: z.enum(["upcoming", "in_progress", "completed", "cancelled"]),
  court: courtSchema,
  venue: locationSchema,
});

export type Slot = z.infer<typeof schedule>["slots"][number];
export type Booking = z.infer<typeof details>;

export async function getAvailability(courtId: string, date: string, signal: AbortSignal, exclude?: string) {
  const params = new URLSearchParams({ date });
  if (exclude) params.set("excludeBookingId", exclude);
  const response = await fetch(`/api/courts/${courtId}/availability?${params}`, { signal });
  if (!response.ok) throw new Error("Could not load the court schedule.");
  return schedule.parse(await response.json());
}

export class BookingError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export async function listBookings(signal: AbortSignal) {
  const response = await fetch("/api/bookings/me", { signal });
  if (response.status === 401) return [];
  if (!response.ok) throw new Error("Could not load your bookings.");
  return z.object({ bookings: z.array(details) }).parse(await response.json()).bookings;
}

function times({ startAt, endAt }: { startAt: string; endAt: string }) {
  return { startAt, endAt };
}

async function write(path: string, method: string, key: string, body: object) {
  const response = await fetch("/api/bookings" + path, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      throw new BookingError("SESSION_REQUIRED", "Check that cookies are enabled for GameOn and try again.");
    }
    const error = z.object({ code: z.string(), message: z.string() }).parse(data.error);
    throw new BookingError(error.code, error.message);
  }
  return z.object({ booking }).parse(data).booking;
}

type Selection = { courtId: string; slot: Slot; key: string; original?: Booking };

export async function reserveCourt({ courtId, slot, key, original }: Selection) {
  if (original) {
    return write(`/${original.id}/reschedule`, "PATCH", key, { ...times(slot), expected: times(original) });
  }
  const session = await fetch("/api/session", { method: "POST" });
  if (!session.ok) throw new Error("Could not start the demo session.");
  return write("", "POST", key, { courtId, ...times(slot) });
}

export function cancelBooking({ original, key }: { original: Booking; key: string }) {
  return write(`/${original.id}/cancel`, "POST", key, { expected: times(original) });
}

export function refreshBookings(cache: QueryClient) {
  void cache.invalidateQueries({ queryKey: ["availability"] });
  void cache.invalidateQueries({ queryKey: ["bookings"] });
}
