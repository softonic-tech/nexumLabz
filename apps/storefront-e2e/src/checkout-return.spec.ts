import { expect, test } from "./fixtures";

/**
 * PAYMENT-RETURN GUARD. Do not delete.
 *
 * `apps/api` mints the Whop `redirect_url` from `CHECKOUT_PROCESSING_PATH` in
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
 * THIS SUITE RUNS AGAINST A LIVE API. `NX-2026-000123` is an order number
 * nothing minted, so it comes back as a real 404 and the page reports
 * `notFound`. Do not "fix" this to assert a `polling` spinner instead: a
 * spinner here is a symptom of the API being down, not a property worth
 * protecting, and asserting it would make the suite pass with no API at all.
 *
 * The property is: THE SCREEN NEVER CLAIMS SUCCESS ON ITS OWN. It holds whether
 * the API answers 404, answers "still processing", or cannot be reached at all,
 * and the assertion below is written so that all three pass and only a forged
 * "paid" fails.
 */
test.describe("the hosted-checkout return URL resolves", () => {
  test("GET /es/checkout/processing serves the Spanish waiting state", async ({ page }) => {
    const response = await page.goto("/es/checkout/processing?order=NX-2026-000123");

    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByTestId("checkout-processing")).toBeVisible();
    await expect(page.getByText("NX-2026-000123")).toBeVisible();
  });

  test("GET /checkout/processing serves the English waiting state (the default locale)", async ({
    page,
  }) => {
    const response = await page.goto("/checkout/processing?order=NX-2026-000123");

    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("checkout-processing")).toBeVisible();
  });

  test("never announces success without the API saying so", async ({ page }) => {
    await page.goto("/es/checkout/processing?order=NX-2026-000123");

    // The return URL is forgeable; only a verified webhook makes an order PAID.
    // `polling` (no API, or the order genuinely still settling) and `notFound`
    // (a live API that has never heard of this number) are both acceptable —
    // `settled` for an order nothing created is not.
    const screen = page.getByTestId("checkout-processing");
    await expect(screen).toBeVisible();
    await expect(screen).toHaveAttribute("data-outcome", /^(polling|notFound)$/);
    await expect(page.getByText("Pago confirmado")).toHaveCount(0);
  });

  test("a link with no order number degrades to an explanation, not a crash", async ({
    page,
  }) => {
    const response = await page.goto("/es/checkout/processing");

    expect(response?.status()).toBeLessThan(400);
    await expect(page.getByText("Falta la referencia del pedido")).toBeVisible();
  });
});
