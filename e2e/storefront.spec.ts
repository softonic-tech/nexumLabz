import { expect, test } from "@playwright/test";

test("home loads in Spanish (default locale)", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("SUPLEMENTOS DE PRECISIÓN", { exact: true })).toBeVisible();
});

test("English home at /en", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByText("PRECISION SUPPLEMENTS", { exact: true })).toBeVisible();
});

test("compliance disclaimer present on every page", async ({ page }) => {
  for (const path of ["/", "/products", "/faq", "/terms"]) {
    await page.goto(path);
    await expect(page.getByTestId("compliance-disclaimer")).toContainText(
      "complementos alimenticios",
    );
  }
});

test("prices are visible to guests on the catalog", async ({ page }) => {
  await page.goto("/products");
  // At least one product card shows a price (public pricing). Currency symbol
  // depends on the store; assert a digit-with-currency pattern appears.
  await expect(page.locator("main")).toContainText(/[€$£]\s?\d/);
});

test("add to cart → checkout handoff", async ({ page, request }) => {
  // Requires WP-side CoCart (not installed yet → 404). Skip until available.
  const probe = await request.get("https://nexumlabs.eu/wp-json/cocart/v2/cart").catch(() => null);
  test.skip(!probe || probe.status() === 404, "CoCart not installed on WP yet");

  await page.goto("/products");
  await page.locator("main a[href*='/products/']").first().click();
  await page.getByRole("button", { name: /Añadir al carrito/ }).click();
  await expect(page.getByRole("button", { name: /Añadido/ })).toBeVisible();

  await page.goto("/cart");
  const checkout = page.getByRole("button", { name: /Finalizar compra/ });
  await expect(checkout).toBeVisible();
  await checkout.click();
  await page.waitForURL(/\/checkout\/?\?cocart-load-cart=/);
});
