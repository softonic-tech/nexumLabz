import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";
import tseslint from "typescript-eslint";
import nxPlugin from "@nx/eslint-plugin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const compat = new FlatCompat({ baseDirectory: __dirname });

/** The two Next.js apps. Next-specific rules must not leak onto NestJS source. */
const NEXT_APPS = ["apps/storefront/**/*.{ts,tsx}", "apps/dashboard/**/*.{ts,tsx}"];

/** Everything that participates in locale-aware routing. */
const WEB_SOURCE = [...NEXT_APPS, "libs/ui/**/*.{ts,tsx}", "libs/i18n/**/*.{ts,tsx}"];

const eslintConfig = [
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/out/**",
      "**/coverage/**",
      ".nx/**",
      "**/next-env.d.ts",
      "**/postcss.config.mjs",
      // Reference material, not buildable source — kept in place but out of the
      // lint path so it cannot fail CI.
      "docs/**",
      "Ascend BioLabs landing page/**",
      "content.md",
    ],
  },

  // ---------------------------------------------------------------------------
  // Baseline TypeScript rules for EVERY project, Next and Nest alike.
  // Applied via typescript-eslint directly rather than via `next/typescript`,
  // because that preset is scoped to the Next apps below.
  // ---------------------------------------------------------------------------
  ...tseslint.configs.recommended.map((config) => ({
    ...config,
    files: ["apps/**/*.{ts,tsx}", "libs/**/*.{ts,tsx}", "tools/**/*.ts"],
  })),

  {
    files: ["apps/**/*.{ts,tsx}", "libs/**/*.{ts,tsx}", "tools/**/*.ts"],
    rules: {
      // The zero-`any` mandate. Mechanically enforced, never reviewer diligence.
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-ignore": true,
          "ts-nocheck": true,
          // Allowed only with a real justification, never to silence a genuine error.
          "ts-expect-error": "allow-with-description",
          minimumDescriptionLength: 20,
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // Nx module boundaries. This is the only MECHANICAL guard keeping libs/db
  // (and therefore Prisma) out of a browser bundle — a Next app importing it
  // is a lint error rather than a 4MB surprise at build time.
  // ---------------------------------------------------------------------------
  {
    files: ["apps/**/*.{ts,tsx}", "libs/**/*.{ts,tsx}"],
    plugins: { "@nx": nxPlugin },
    rules: {
      "@nx/enforce-module-boundaries": [
        "error",
        {
          enforceBuildableLibDependency: false,
          // `@/…` is an app-LOCAL alias (each Next app maps it to its own
          // ./src). Nx would otherwise read every such import as a
          // cross-project one and demand relative paths, which would mean
          // rewriting imports in ~33 storefront files during what the
          // migration order requires to be a pure, behaviour-free move.
          // Cross-project imports still go through @nexum/* and are still
          // fully constrained by depConstraints below.
          allow: ["@/*", "@/**"],
          depConstraints: [
            {
              sourceTag: "scope:web",
              onlyDependOnLibsWithTags: ["scope:shared"],
            },
            {
              sourceTag: "scope:server",
              onlyDependOnLibsWithTags: ["scope:shared", "scope:server"],
            },
            {
              // Shared libs (money, config, i18n, ui) are imported by BOTH Next
              // apps, so they may only depend on other shared libs. This is what
              // stops @nexum/money from one day importing @nexum/db and dragging
              // Prisma into a browser bundle.
              sourceTag: "scope:shared",
              onlyDependOnLibsWithTags: ["scope:shared"],
            },
            {
              // libs/contracts is the shared vocabulary: it must stay importable
              // from a browser bundle, so it depends on nothing but zod.
              sourceTag: "type:contract",
              onlyDependOnLibsWithTags: [],
            },
            {
              // libs/testing binds fakes for both server and shared ports, so it
              // needs to see both. It is kept out of production bundles by the
              // `type:testing` tag plus the import restriction below, not by
              // limiting what it may depend on.
              sourceTag: "type:testing",
              onlyDependOnLibsWithTags: ["scope:shared", "scope:server"],
            },
          ],
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // apps/api-e2e may reach into apps/api's source. Nothing else may.
  //
  // The integration suites exist to boot the REAL Nest graph — AppModule, the
  // real repository, the real webhook controller — against a real Postgres. A
  // suite that hand-assembled a smaller graph, or imported a copy of the module
  // under test, would be verifying a container the application never builds,
  // which is the one thing an integration test must not do.
  //
  // There is no `@nexum/*` alias to route this through: those exist for `libs/*`
  // only, deliberately, because an application is not an importable package. So
  // a relative path is the only mechanism available, and this override is scoped
  // to `apps/api-e2e/**` + `../../api/src/**` so it cannot become a general
  // licence for apps to import each other's internals. The depConstraints above
  // still apply to every other import in these files: api-e2e is tagged
  // `scope:server`, so it still cannot reach a `scope:web` lib.
  // ---------------------------------------------------------------------------
  {
    files: ["apps/api-e2e/**/*.ts"],
    plugins: { "@nx": nxPlugin },
    rules: {
      "@nx/enforce-module-boundaries": [
        "error",
        {
          enforceBuildableLibDependency: false,
          allow: ["@/*", "@/**", "../../api/src/*", "../../api/src/**"],
          depConstraints: [
            {
              sourceTag: "scope:server",
              onlyDependOnLibsWithTags: ["scope:shared", "scope:server"],
            },
          ],
        },
      ],
    },
  },

  // ---------------------------------------------------------------------------
  // Next.js presets — scoped with `files:` so React-hooks and next/* rules are
  // never applied to NestJS source in apps/api and apps/worker.
  // ---------------------------------------------------------------------------
  ...compat.extends("next/core-web-vitals", "next/typescript").map((config) => ({
    ...config,
    files: NEXT_APPS,
  })),
  {
    files: NEXT_APPS,
    settings: { next: { rootDir: "apps/storefront" } },
  },

  // ---------------------------------------------------------------------------
  // Locale-aware routing invariant.
  // ---------------------------------------------------------------------------
  {
    files: WEB_SOURCE,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "next/link",
              message: "Import Link from '@/i18n/navigation' for locale-aware routing.",
            },
            {
              name: "next/navigation",
              importNames: ["redirect", "usePathname", "useRouter", "permanentRedirect"],
              message: "Import these from '@/i18n/navigation' for locale-aware routing.",
            },
          ],
        },
      ],
    },
  },
  {
    // The navigation module itself re-exports from next-intl, not next/* — and
    // notFound/other non-navigation helpers from next/navigation stay allowed elsewhere.
    //
    // MIGRATION NOTE: this glob moved from "src/i18n/navigation.ts". It is a
    // DETERMINISTIC break if it is ever left pointing at a stale path — the file
    // instantly violates the very rule it is exempt from.
    files: [
      "apps/storefront/src/i18n/navigation.ts",
      "apps/dashboard/src/i18n/navigation.ts",
      "libs/i18n/src/**/navigation.ts",
    ],
    rules: { "no-restricted-imports": "off" },
  },
];

export default eslintConfig;
