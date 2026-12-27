import express, { type ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { createVenueRouter } from "./venues.js";
import { createBookingRouter } from "./bookings.js";

const unhandledError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) return next(error);
  if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
    response.status(error.status).json({ error: { code: "INVALID_BODY", message: "Check the JSON request body." } });
    return;
  }

  console.error("GameOn request failed", error);
  response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "The request could not be completed." } });
};

export function createApp(db: Pool) {
  const app = express();
  app.disable("x-powered-by");

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.get("/api/ready", async (_request, response) => {
    try {
      await db.query(`SELECT b.id, u.session_hash, c.latitude
                      FROM bookings b JOIN users u ON u.id = b.user_id
                      JOIN courts c ON c.id = b.court_id LIMIT 0`);
      response.json({ status: "ready" });
    } catch {
      response.status(503).json({ error: { code: "DATABASE_NOT_READY", message: "The database is not ready." } });
    }

  });

  app.use("/api/venues", createVenueRouter(db));
  app.use("/api", express.json({ limit: "16kb" }), createBookingRouter(db));

  app.use((_request, response) => {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Endpoint not found." } });
  });
  app.use(unhandledError);

  return app;
}
