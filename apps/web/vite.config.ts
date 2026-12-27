import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const workspace = fileURLToPath(new URL("../../", import.meta.url));

async function waitForApi(target: string) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const response = await fetch(new URL("/api/ready", target), {
      signal: AbortSignal.timeout(1500),
    }).catch(() => undefined);
    if (response?.ok) return;
    await delay(200);
  }
  throw new Error("GameOn API did not become ready. Check the API output and database settings.");
}

export default defineConfig(async ({ mode, command }) => {
  const env = loadEnv(mode, workspace, "");
  const apiTarget = env.API_PROXY_TARGET || `http://127.0.0.1:${env.PORT || 3000}`;
  if (command === "serve" && process.env.GAMEON_WAIT_FOR_API === "1") {
    await waitForApi(apiTarget);
  }

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    server: {
      fs: { allow: [fileURLToPath(new URL("./", import.meta.url)), workspace + "node_modules"] },
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: { "/api": apiTarget },
    },
  };
});
