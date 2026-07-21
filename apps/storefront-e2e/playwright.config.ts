import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./src",
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3002",
    trace: "retain-on-failure",
    // Force Spanish locale so the middleware serves es (default) at /
    // without the browser's en-US Accept-Language header overriding it.
    locale: "es-ES",
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // pnpm/nx, never npm — the workspace has a single pnpm lockfile.
        // `pnpm nx` resolves the workspace root from any cwd.
        command: "pnpm nx run storefront:dev --port=3002",
        url: "http://localhost:3002",
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
