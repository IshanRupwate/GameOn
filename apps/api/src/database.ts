import { readdir, readFile } from "node:fs/promises";
import type { PoolClient } from "pg";
import { createPool } from "./db.js";

const migrations = new URL("../../../db/migrations/", import.meta.url);
const seed = new URL("../../../db/seed.sql", import.meta.url);

async function migrate(client: PoolClient) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort();
  const { rows } = await client.query<{ filename: string }>("SELECT filename FROM schema_migrations");
  const applied = new Set(rows.map((row) => row.filename));

  for (const filename of files) {
    if (applied.has(filename)) continue;

    await client.query(await readFile(new URL(filename, migrations), "utf8"));
    await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [filename]);
  }
}

async function main() {
  const action = process.argv[2];
  if (action !== "migrate" && action !== "seed") {
    throw new Error("Expected the database action migrate or seed");
  }

  const pool = createPool();
  try {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize migration and seed runs against this database.
      await client.query("SELECT pg_advisory_xact_lock(74832, 1)");

      if (action === "migrate") {
        await migrate(client);
      } else {
        await client.query(await readFile(seed, "utf8"));
      }

      await client.query("COMMIT");
      console.log(`GameOn database ${action} completed`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Database command failed");
  process.exitCode = 1;
});
