import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

const workspaceRoot = path.resolve(__dirname, "../..");

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**"],
    server: {
      deps: {
        // next-intl ESM imports next/navigation (CJS shim) — inline so Vite
        // can handle the CommonJS→ESM boundary without a "Cannot find module" error.
        inline: ["next-intl"],
      },
    },
  },
  resolve: {
    alias: {
      // Vitest does not read tsconfig `paths`; these must mirror tsconfig.base.json.
      "@": path.resolve(__dirname, "src"),
      "@nexum/contracts": path.resolve(workspaceRoot, "libs/contracts/src/index.ts"),
      "@nexum/money": path.resolve(workspaceRoot, "libs/money/src/index.ts"),
      "@nexum/rich-text": path.resolve(workspaceRoot, "libs/rich-text/src/index.ts"),
      "@nexum/config": path.resolve(workspaceRoot, "libs/config/src/index.ts"),
      "@nexum/i18n": path.resolve(workspaceRoot, "libs/i18n/src/index.ts"),
      "@nexum/session": path.resolve(workspaceRoot, "libs/session/src/index.ts"),
      "@nexum/ui": path.resolve(workspaceRoot, "libs/ui/src/index.ts"),
      "@nexum/testing": path.resolve(workspaceRoot, "libs/testing/src/index.ts"),
    },
  },
});
