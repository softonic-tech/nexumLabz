import { expect, test } from "./fixtures";

/**
 * Storefront smoke, against OUR OWN API.
 *
 * The add-to-cart → cart → checkout handoff is the one path in the store where a
 * regression costs money, so it is covered end to end here.
 *
 * These tests require the API and its database to be up. They are a smoke suite,
 * not a unit suite: they assert that the pages render off real data, not that any
 * particular product exists.
 *
 * NOTE FOR GREPPERS: this is the ONE file outside `docs/` that still spells the
 * legacy WordPress/CoCart URL patterns, and it does so deliberately — the guard
 * below cannot detect a string it is not allowed to name.
 */

test("home loads in Spanish at /es", async ({ page }) => {
  await page.goto("/es");
  await expect(
    page.getByRole("heading", { level: 1, name: "Péptidos premium en toda Europa" }),
  ).toBeVisible();
});

test("English home at / (the default locale)", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Premium peptides across Europe" }),
  ).toBeVisible();
});

test("compliance disclaimer present on every page", async ({ page }) => {
  // Structural: it renders in the ROOT LAYOUT's <Footer />, so no page can omit
  // it. This is the test that notices if someone moves it into a page.
  for (const path of ["/es", "/es/products", "/es/faq", "/es/terms", "/es/checkout"]) {
    await page.goto(path);
    await expect(page.getByTestId("compliance-disclaimer")).toContainText(
      "fines de investigación",
    );
  }
});

test("prices are visible to guests on the catalog", async ({ page }) => {
  await page.goto("/es/products");
  // Public pricing: no gate, no login. The currency symbol's position depends on
  // the locale, so match a digit adjacent to one either way.
  await expect(page.locator("main")).toContainText(/[€$£]\s?\d|\d[,.]\d{2}\s?[€$£]/);
});

test("no page reaches WordPress", async ({ page }) => {
  // The permanent regression guard. A single surviving legacy call would keep
  // the storefront dependent on a host we no longer run, and it would fail as a
  // slow blank section rather than as an error — so assert on the network, not
  // on the rendered output.
  const wordpressRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/wp-json|wp-content|cocart|nexumlabs\.eu/i.test(url)) wordpressRequests.push(url);
  });

  for (const path of ["/", "/products", "/bundles", "/contact"]) {
    await page.goto(path);
  }

  expect(wordpressRequests).toEqual([]);
});

test("a product detail page sells a VARIANT and shows a REF", async ({ page }) => {
  await page.goto("/es/products");
  await page.locator("main a[href*='/products/']").first().click();

  // The SKU, not a numeric id — ids are UUIDs on the platform API.
  await expect(page.getByText(/REF\s+\S+/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Añadir al carrito/ })).toBeVisible();
});

test("add to cart → cart → checkout handoff", async ({ page }) => {
  await page.goto("/es/products");
  await page.locator("main a[href*='/products/']").first().click();

  const add = page.getByRole("button", { name: /Añadir al carrito/ });
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByRole("button", { name: /Añadido/ })).toBeVisible();

  await page.goto("/es/cart");
  // A LINK, not a button that navigates off-site with the cart key in a query
  // string. The destination is this app's own checkout route.
  const checkout = page.getByRole("link", { name: /Finalizar compra/ });
  await expect(checkout).toBeVisible();
  await checkout.click();

  await page.waitForURL(/\/checkout\/?$/);
  // The checkout collects what `POST /v1/checkout` requires; the presence of the
  // email field is the cheapest proof the page rendered rather than 404ing.
  await expect(page.getByLabel("Email")).toBeVisible();
});

test("checkout prices shipping from the API once a destination is chosen", async ({ page }) => {
  await page.goto("/es/products");
  await page.locator("main a[href*='/products/']").first().click();
  await page.getByRole("button", { name: /Añadir al carrito/ }).click();
  await expect(page.getByRole("button", { name: /Añadido/ })).toBeVisible();

  await page.goto("/es/checkout");
  await page.getByLabel("Código postal").fill("28001");
  await page.getByLabel("País").selectOption("ES");

  // `shippingMethodId` is a shipping_rate id and is obtainable ONLY from
  // POST /v1/shipping/quote — without it checkout is unreachable by construction.
  const options = page.getByTestId("shipping-options");
  await expect(options).toHaveAttribute("data-state", "options", { timeout: 15_000 });
  await expect(options.getByRole("radio").first()).toBeVisible();
});

test("robots.txt and sitemap.xml are served by the storefront itself", async ({ request }) => {
  // The storefront emits both itself. Without them the catalog is undiscoverable
  // — every product link lives behind a rendered grid.
  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBe(true);
  expect(await robots.text()).toContain("sitemap.xml");

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  expect(await sitemap.text()).toContain("/products");
});
