import { defineConfig } from "vitest/config";
import swc from "unplugin-swc";

export default defineConfig({
  // Same decorator-metadata requirement as apps/api: these suites boot real
  // Nest modules against a real Postgres.
  plugins: [
    swc.vite({
      module: { type: "es6" },
      jsc: {
        target: "es2022",
        parser: { syntax: "typescript", decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.spec.ts"],
    exclude: ["node_modules/**"],
    // Integration suites bring up a Postgres container per suite.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
