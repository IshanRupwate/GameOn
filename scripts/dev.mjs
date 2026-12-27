import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";

function npm(...args) {
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], { stdio: "inherit" });
}

async function checkPort(port, host) {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => server.close(resolve));
  });
}

async function startDatabase() {
  const port = 55432;
  await checkPort(port, "127.0.0.1");
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const databaseDir = resolve(".gameon/postgres");
  const passwordPath = resolve(".gameon/password");
  const initialized = existsSync(resolve(databaseDir, "PG_VERSION"));
  mkdirSync(".gameon", { recursive: true, mode: 0o700 });
  if (!initialized && !existsSync(passwordPath)) {
    writeFileSync(passwordPath, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
  }
  const password = readFileSync(passwordPath, "utf8");
  const postgres = new EmbeddedPostgres({
    databaseDir,
    port,
    user: "gameon",
    password,
    authMethod: "scram-sha-256",
    postgresFlags: ["-h", "127.0.0.1", "-c", "unix_socket_directories="],
    initdbFlags: ["--encoding=UTF8", "--no-locale"],
    autoRehydrateSymlinks: true,
    persistent: true,
    onLog(message) {
      for (const line of message.split("\n")) {
        if (/FATAL|ERROR|PANIC/.test(line) && !line.includes("terminating connection due to administrator command")) {
          console.error(line);
        }
      }
    },
  });

  console.log("Starting GameOn PostgreSQL on 127.0.0.1:" + port);
  if (!initialized) await postgres.initialise();
  await postgres.start();
  process.env.DATABASE_URL = `postgresql://gameon:${password}@127.0.0.1:${port}/postgres`;
  return postgres;
}

async function main() {
  const required = ["@gameon/api", "@gameon/web", "concurrently", "embedded-postgres", "tsx", "vite"];
  if (required.some((name) => !existsSync(`node_modules/${name}/package.json`))) {
    console.log("Installing GameOn workspace dependencies…");
    npm("ci", "--include=dev", "--no-audit", "--no-fund");
  }

  if (existsSync(".env")) process.loadEnvFile(".env");
  await checkPort(Number(process.env.PORT || 3000), process.env.HOST || "127.0.0.1");
  await checkPort(5173, "127.0.0.1");

  const { default: concurrently } = await import("concurrently");
  const postgres = process.env.DATABASE_URL ? null : await startDatabase();
  if (postgres) process.once("SIGINT", () => console.log("\nStopping GameOn and local PostgreSQL…"));
  try {
    const databaseHost = new URL(process.env.DATABASE_URL).hostname;
    if (["127.0.0.1", "localhost", "[::1]"].includes(databaseHost)) {
      npm("run", "db:migrate");
      npm("run", "db:seed");
    }

    const { result } = concurrently([
      { name: "api", command: "npm run dev:api" },
      { name: "web", command: "npm run dev:web", env: { GAMEON_WAIT_FOR_API: "1" } },
    ], {
      prefix: "name",
      killOthersOn: ["failure", "success"],
    });
    await result;
  } finally {
    await postgres?.stop();
  }
}

main().catch((error) => {
  console.error(error?.message ?? "GameOn failed to start. Check the service output above.");
  process.exitCode = 1;
});
