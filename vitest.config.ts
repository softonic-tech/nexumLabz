import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["e2e/**", "node_modules/**"],
    server: {
      deps: {
        // next-intl ESM imports next/navigation (CJS shim) — inline so Vite
        // can handle the CommonJS→ESM boundary without a "Cannot find module" error.
        inline: ["next-intl"],
      },
    },
  },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
