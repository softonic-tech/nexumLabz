import { test as base, expect } from "@playwright/test";

/**
 * Shared fixtures for this suite. Import `test`/`expect` from HERE, not from
 * `@playwright/test` directly, in any spec that navigates the storefront.
 *
 * WHY. `AgeGate` (`apps/storefront/src/components/age-gate.tsx`) is a
 * mandatory, non-dismissible overlay shown once per browser before anything
 * else on the site is usable — no Escape, no scrim click, and the rest of the
 * page is made `inert` while it is open. Every existing spec in this suite
 * predates it and drives the real page underneath (clicking products, adding
 * to cart, filling checkout) with no idea the gate exists. Seeding its
 * `localStorage` flag via `addInitScript`, which runs before ANY of the page's
 * own scripts on every navigation, means the gate never renders in this suite
 * at all — the same effect as a returning visitor's real browser, which is
 * the state most of what this suite tests actually cares about.
 *
 * `AGE_GATE_STORAGE_KEY` is duplicated from `age-gate.tsx` rather than
 * imported: this package cannot import a `"use client"` component from the
 * app under test, the same reason `CART_TOKEN_HEADER` is restated rather than
 * shared across the api/dashboard boundary elsewhere in this repo. A key
 * renamed in one place and not the other fails this suite VISIBLY — every
 * spec that navigates past the home page would start hitting the gate again —
 * rather than silently, which is the property that duplication-with-a-comment
 * trades for not being able to share the constant directly.
 */
const AGE_GATE_STORAGE_KEY = "nexum_age_gate_ok_v3";

export const test = base.extend<object>({
  page: async ({ page }, use) => {
    await page.addInitScript((key: string) => {
      window.localStorage.setItem(key, "1");
    }, AGE_GATE_STORAGE_KEY);
    await use(page);
  },
});

export { expect };
