import { Pool } from "pg";
import { config } from "./config.js";

export function createPool() {
  const pool = new Pool({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 5_000,
  });

  pool.on("error", (error) => {
    // The local PostgreSQL process can receive Ctrl+C before the API does.
    if ("code" in error && error.code === "57P01") {
      console.info("PostgreSQL closed an idle connection during shutdown.");
      return;
    }
    console.error("An idle PostgreSQL connection failed", error.message);
  });

  return pool;
}
