import { expect, test } from "./fixtures";

/**
 * REGRESSION GUARD — docs/superpowers/specs/2026-09-24-client-feedback-changes.md §2.
 *
 * The client reported that after visiting /affiliate ("Hazte afiliado") no header
 * menu link worked. The cause was a hydration mismatch in the affiliate form's
 * ~249-option country `<select>`: names and order came from `Intl.DisplayNames`
 * + `localeCompare` at render, so Node's prerender and the browser's hydration
 * (Safari / iOS in particular) could disagree, React discarded the server HTML
 * and client-side navigation from that state was unreliable. The names now come
 * from a static table (`apps/storefront/src/lib/countries.data.ts`).
 *
 * Chromium's ICU usually matches Node's, so this spec may not reproduce the
 * original bug on its own; it pins the user-visible contract (the menu works
 * after /affiliate) and fails loudly if a hydration error is logged there.
 */
test.describe("header navigation after /affiliate", () => {
  test("a header nav link still navigates, with no hydration error", async ({ page }) => {
    const hydrationErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && /hydrat/i.test(message.text())) {
        hydrationErrors.push(message.text());
      }
    });
    page.on("pageerror", (error) => {
      if (/hydrat/i.test(error.message)) {
        hydrationErrors.push(error.message);
      }
    });

    await page.goto("/es/affiliate");
    await expect(page.getByRole("heading", { level: 1, name: "Programa de afiliados" })).toBeVisible();
    // The select is the component that used to diverge; make sure it rendered.
    await expect(page.locator("#affiliate-country option[value='ES']")).toHaveText("España");

    const nav = page.getByRole("navigation", { name: "Navegación principal" });
    await nav.getByRole("link", { name: "FAQ" }).click();

    await expect(page).toHaveURL(/\/faq$/);
    await expect(page.getByRole("heading", { level: 1, name: "Preguntas frecuentes" })).toBeVisible();
    expect(hydrationErrors).toEqual([]);
  });
});
