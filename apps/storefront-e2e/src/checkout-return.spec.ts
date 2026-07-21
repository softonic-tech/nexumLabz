import { expect, test } from "@playwright/test";

/**
 * PAYMENT-RETURN GUARD. Do not delete.
 *
 * `apps/api` mints the TagadaPay `returnUrl` from `CHECKOUT_PROCESSING_PATH` in
 * `payments.service.ts`, composed through `@nexum/i18n` so it carries the right
 * locale prefix. Nothing in the type system connects that string to a route in
 * this app — a URL is just a string — so moving or renaming the processing page
 * leaves typecheck, lint and every unit test green while a customer who has just
 * paid lands on a 404. That reads as "the payment failed" and produces a second
 * attempt on a card that was already charged.
 *
 * The API's own suite asserts the URL it generates (`payments.service.test.ts`).
 * This asserts the other half: that the URL resolves here, in both locales.
 *
 * NOTE: no API is running under this suite, so the poll fails and the page stays
 * in its waiting state. That is exactly what should be asserted — the screen
 * must never claim success on its own, least of all when it cannot reach the one
 * service allowed to confirm it.
 */
test.describe("the hosted-checkout return URL resolves", () => {
  test("GET /checkout/processing serves the Spanish waiting state", async ({ page }) => {
    const response = await page.goto("/checkout/processing?order=NX-2026-000123");

    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByTestId("checkout-processing")).toBeVisible();
    await expect(page.getByText("NX-2026-000123")).toBeVisible();
  });

  test("GET /en/checkout/processing serves the English waiting state", async ({
    page,
  }) => {
    const response = await page.goto("/en/checkout/processing?order=NX-2026-000123");

    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("checkout-processing")).toBeVisible();
  });

  test("never announces success without the API saying so", async ({ page }) => {
    await page.goto("/checkout/processing?order=NX-2026-000123");

    // The return URL is forgeable; only a verified webhook makes an order PAID.
    await expect(page.getByTestId("checkout-processing")).toHaveAttribute(
      "data-outcome",
      "polling",
    );
    await expect(page.getByText("Pago confirmado")).toHaveCount(0);
  });

  test("a link with no order number degrades to an explanation, not a crash", async ({
    page,
  }) => {
    const response = await page.goto("/checkout/processing");

    expect(response?.status()).toBeLessThan(400);
    await expect(page.getByText("Falta la referencia del pedido")).toBeVisible();
  });
});
