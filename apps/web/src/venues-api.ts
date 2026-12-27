import { z } from "zod";
import { sportSchema, type Sport } from "./sports";

export const locationSchema = z.object({
  name: z.string(),
  address: z.string(),
  city: z.string(),
  timezone: z.string(),
});

const venue = locationSchema.extend({
  id: z.uuid(),
  amenities: z.array(z.string()),
  courtCount: z.int().positive(),
  fromPriceMinor: z.int().nonnegative(),
});

const catalog = z.object({ venues: z.array(venue) });
export const courtSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  hourlyPriceMinor: z.int().nonnegative(),
  sport: sportSchema,
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
});
const courtList = z.object({ courts: z.array(courtSchema) });

export type Venue = z.infer<typeof venue>;
export type Court = z.infer<typeof courtList>["courts"][number];

export async function listVenues(sport: Sport, search: string, signal: AbortSignal) {
  const params = new URLSearchParams({ sport, q: search });
  const response = await fetch(`/api/venues?${params}`, { signal });
  if (!response.ok) throw new Error("Venue catalog is unavailable");

  return catalog.parse(await response.json()).venues;
}

export async function listCourts(sport: Sport, venueId: string, signal: AbortSignal) {
  const response = await fetch(`/api/venues/${encodeURIComponent(venueId)}/courts?sport=${sport}`, { signal });
  if (!response.ok) throw new Error("Court information is unavailable");

  return courtList.parse(await response.json()).courts;
}
