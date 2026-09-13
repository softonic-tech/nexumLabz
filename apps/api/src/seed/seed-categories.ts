/**
 * Upserts ONLY the navigation category taxonomy — nothing else.
 *
 * Run with: `pnpm nx run api:seed-categories` (see package.json).
 *
 * WHY THIS EXISTS SEPARATELY FROM `seed.ts`:
 * `seed.ts` seeds a KNOWN admin password and three fixture products alongside
 * its categories, runs its ENTIRE seed unconditionally as a side effect of
 * being imported (there is no `require.main` guard), and is meant for a
 * fresh dev/staging database, never one with real orders in it. Its own guard
 * against running "in production" checks `NODE_ENV`, and this deployment
 * deliberately runs the live API with `NODE_ENV=development` (a pinned,
 * intentional quirk of the deploy config) — so that guard would NOT stop
 * `seed.ts` from running against the real database if it were ever imported
 * or invoked there. This script imports ONLY the plain-data taxonomy from
 * `./seed-taxonomy` (which has no top-level side effects of its own) and
 * never touches `seed.ts` at all, so the 7-category taxonomy requested in
 * `docs/superpowers/specs/2026-09-12-storefront-visual-and-catalog-changes.md`
 * can be applied to a live database with nothing else at risk.
 *
 * SAFE TO RUN AGAINST A LIVE DATABASE: every write is an upsert keyed on the
 * unique `slug` column (mirroring `seedCategories()` in `seed.ts`), so running
 * it once, twice, or against a database that already has these categories is
 * a no-op past the first run. It never touches `Product`, `Order`, `User`, or
 * any other table.
 */

import { PrismaClient } from "@prisma/client";
import { CATEGORIES } from "./seed-taxonomy";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  for (const category of CATEGORIES) {
    const result = await prisma.category.upsert({
      where: { slug: category.slug },
      update: {
        name: { es: category.es, en: category.en },
        sortOrder: category.sortOrder,
        deletedAt: null,
      },
      create: {
        slug: category.slug,
        name: { es: category.es, en: category.en },
        sortOrder: category.sortOrder,
      },
    });
    process.stdout.write(`upserted category: ${result.slug}\n`);
  }
}

main()
  .catch((error: unknown) => {
    process.stderr.write(
      `\nseed-categories failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
