import { Router, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";

const venueId = z.uuid();
const sportFilter = z.enum(["badminton", "cricket", "football", "tennis", "basketball", "pickleball"]).default("badminton");
const venueFilters = z.object({
  sport: sportFilter,
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  maxHourlyPriceMinor: z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(0).max(2_147_483_647)).optional(),
});

function invalidVenueId(response: Response) {
  response.status(400).json({ error: { code: "INVALID_VENUE_ID", message: "Enter a valid venue ID." } });
}

function venueNotFound(response: Response) {
  response.status(404).json({ error: { code: "VENUE_NOT_FOUND", message: "Venue not found." } });
}

export function createVenueRouter(db: Pool) {
  const router = Router();

  router.get("/", async (request, response) => {
    const filters = venueFilters.safeParse(request.query);
    if (!filters.success) {
      response.status(400).json({ error: { code: "INVALID_FILTERS", message: "Enter valid venue filters." } });
      return;
    }

    const { q, city, maxHourlyPriceMinor } = filters.data;
    const { rows } = await db.query(
      `SELECT v.id, v.name, v.address, v.city, v.timezone, v.amenities,
              count(c.id)::int AS "courtCount", min(c.hourly_price_minor) AS "fromPriceMinor"
       FROM venues v
       JOIN courts c ON c.venue_id = v.id AND c.sport = $4
       WHERE ($1::text IS NULL OR strpos(lower(concat_ws(' ', v.name, v.address, v.city)), lower($1)) > 0)
         AND ($2::text IS NULL OR lower(v.city) = lower($2))
       GROUP BY v.id
       HAVING $3::int IS NULL OR min(c.hourly_price_minor) <= $3
       ORDER BY v.name, v.id`,
      [q || null, city || null, maxHourlyPriceMinor ?? null, filters.data.sport],
    );

    response.json({ venues: rows });
  });

  router.get("/:id", async (request, response) => {
    const id = venueId.safeParse(request.params.id);
    if (!id.success) return invalidVenueId(response);

    const { rows } = await db.query(
      'SELECT id, name, address, city, timezone, amenities, image_urls AS "imageUrls" FROM venues WHERE id = $1',
      [id.data],
    );
    if (!rows[0]) return venueNotFound(response);

    response.json({ venue: rows[0] });
  });

  router.get("/:id/courts", async (request, response) => {
    const id = venueId.safeParse(request.params.id);
    if (!id.success) return invalidVenueId(response);

    const sport = sportFilter.safeParse(request.query.sport);
    if (!sport.success) {
      response.status(400).json({ error: { code: "INVALID_SPORT", message: "Choose a listed sport." } });
      return;
    }
    const { rowCount } = await db.query("SELECT id FROM venues WHERE id = $1", [id.data]);
    if (!rowCount) return venueNotFound(response);

    const { rows } = await db.query(
      `SELECT c.id, c.name, c.sport, c.latitude, c.longitude, c.hourly_price_minor AS "hourlyPriceMinor",
              COALESCE(jsonb_agg(jsonb_build_object(
                'weekday', h.weekday, 'openingTime', h.opening_time, 'closingTime', h.closing_time
              ) ORDER BY h.weekday, h.opening_time) FILTER (WHERE h.court_id IS NOT NULL), '[]') AS "operatingHours"
       FROM courts c
       LEFT JOIN operating_hours h ON h.court_id = c.id
       WHERE c.venue_id = $1 AND c.sport = $2
       GROUP BY c.id
       ORDER BY c.name, c.id`,
      [id.data, sport.data],
    );

    response.json({ courts: rows });
  });

  return router;
}
