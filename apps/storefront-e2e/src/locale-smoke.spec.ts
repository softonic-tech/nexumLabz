import { expect, test } from "@playwright/test";

/**
 * MIGRATION GUARD (architecture spec R1). Do not delete.
 *
 * `apps/storefront/src/i18n/request.ts` loads translations with a
 * template-literal dynamic import: `await import(`../../messages/${locale}.json`)`.
 * That is resolved as a bundler context import and is invisible to BOTH tsc and
 * eslint. If `src/` and `messages/` are ever split apart again, typecheck and
 * lint stay perfectly green while every single page 500s at runtime.
 *
 * Nothing else in CI catches that. This does.
 */
test.describe("locale routing renders real translations", () => {
  test("GET / renders Spanish copy", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBeLessThan(400);

    await expect(page.locator("html")).toHaveAttribute("lang", "es");

    // A raw message key leaking into the DOM means the catalogue failed to load.
    await expect(page.locator("body")).not.toContainText("common.");
  });

  test("GET /en renders English copy", async ({ page }) => {
    const response = await page.goto("/en");
    expect(response?.status()).toBeLessThan(400);

    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("body")).not.toContainText("common.");
  });
});
