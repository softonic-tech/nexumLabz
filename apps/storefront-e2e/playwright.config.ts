import { defineConfig } from "@playwright/test";
import { STOREFRONT_BASE_URL } from "./src/e2e-env";

export default defineConfig({
  testDir: "./src",
  timeout: 60_000,
  // Runs BEFORE `webServer`. It verifies the platform API will answer browser
  // requests from this suite's origin — the failure it catches otherwise
  // surfaces as "add to cart does nothing" and reads as a storefront bug. See
  // the module for the full account.
  globalSetup: "./src/global-setup.ts",
  use: {
    baseURL: STOREFRONT_BASE_URL,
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
        // Four minutes, not two. The dev server has to COLD-COMPILE the route
        // Playwright first requests, and that route also pages the catalog off
        // the API. Two minutes is enough for a static shell and is not enough
        // for this on a cold Next cache; the failure reads as "the app is
        // broken" rather than "the build had not finished".
        timeout: 240_000,
      },
});
