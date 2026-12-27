import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { z } from "zod";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) loadEnvFile(envFile);

const environment = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

const result = environment.safeParse(process.env);
if (!result.success) {
  const keys = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
  throw new Error(`Missing or invalid GameOn environment settings: ${keys}`);
}

export const config = result.data;
