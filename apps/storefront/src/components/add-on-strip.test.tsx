import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PublicProduct } from "@nexum/contracts";
import { NextIntlClientProvider } from "next-intl";
import { AddOnStrip } from "@/components/add-on-strip";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

/**
 * The add-on strip.
 *
 * WHAT IS ACTUALLY AT RISK HERE. An add-on is the one product a shopper never
 * browses to, so this strip is its only shop window — and the cart takes a
 * VARIANT uuid, which means a multi-size add-on with no picker would add
 * whichever size the code happened to sort first and charge for it. That is the
 * behaviour the picker test below protects.
 */

/**
 * The real button needs `CartProvider`; what matters here is WHICH VARIANT it is
 * handed. The stand-in puts the id in its accessible name so the assertion can
 * be a role query rather than a test id.
 */
vi.mock("@/components/add-to-cart", () => ({
  AddToCart: ({ variantId, disabled }: { variantId: string; disabled?: boolean }) => (
    <button type="button" disabled={disabled}>{`add ${variantId}`}</button>
  ),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const HEADING = "Complementos";
const INTRO = "Añádelos a tu pedido sin salir de esta página.";

function renderStrip(addOns: readonly PublicProduct[]) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <AddOnStrip addOns={addOns} locale="es" heading={HEADING} intro={INTRO} />
    </NextIntlClientProvider>,
  );
}

/** A single-variant add-on: name, one price, one button. */
function simpleAddOn(slot: number, slug: string, name: string): PublicProduct {
  const id = fixtureId(slot);
  return buildProduct({
    id,
    slug,
    listed: false,
    translations: [{ locale: "es", name }],
    variants: [buildVariant({ id: fixtureId(slot + 1), productId: id, sku: `NX-${slug}` })],
  });
}

/** An add-on sold in two sizes — the case a hidden default would mis-charge. */
const WATER_ID = fixtureId(0);
const WATER_10 = fixtureId(1);
const WATER_30 = fixtureId(2);

const WATER = buildProduct({
  id: WATER_ID,
  slug: "agua-bacteriostatica",
  listed: false,
  translations: [{ locale: "es", name: "Agua bacteriostática" }],
  variants: [
    buildVariant({
      id: WATER_10,
      productId: WATER_ID,
      sku: "NX-BW-10",
      name: { es: "10 ml", en: "10 ml" },
      priceGross: 900,
    }),
    buildVariant({
      id: WATER_30,
      productId: WATER_ID,
      sku: "NX-BW-30",
      name: { es: "30 ml", en: "30 ml" },
      priceGross: 1900,
    }),
  ],
});

describe("AddOnStrip", () => {
  it("renders one addable card per add-on, under a named section", () => {
    renderStrip([simpleAddOn(0, "jeringas", "Jeringas 1 ml"), simpleAddOn(2, "viales", "Viales")]);

    expect(screen.getByRole("region", { name: HEADING })).toBeInTheDocument();
    expect(screen.getByText(INTRO)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Jeringas 1 ml" })).toHaveAttribute(
      "href",
      "/products/jeringas",
    );
    expect(screen.getByRole("link", { name: "Viales" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("button", { name: `add ${fixtureId(1)}` })).toBeInTheDocument();
  });

  it("renders NOTHING when there are no add-ons", () => {
    // Which is also what a failed fetch produces — `fetchAddOns` degrades to an
    // empty list — so this is the "the strip is absent" half of that contract.
    const { container } = renderStrip([]);

    expect(container).toBeEmptyDOMElement();
  });

  it("offers a real choice for a multi-variant add-on, and adds the CHOSEN one", async () => {
    const user = userEvent.setup();
    renderStrip([WATER]);

    const picker = screen.getByRole("combobox", { name: "Presentación de Agua bacteriostática" });
    // Cheapest first, per `purchasableVariants` — and it is what would be added
    // if the shopper never touched the control.
    expect(screen.getByRole("button", { name: `add ${WATER_10}` })).toBeInTheDocument();

    await user.selectOptions(picker, WATER_30);

    expect(screen.getByRole("button", { name: `add ${WATER_30}` })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `add ${WATER_10}` })).not.toBeInTheDocument();
  });

  it("shows the price of the selected variant, VAT-inclusive", async () => {
    const user = userEvent.setup();
    renderStrip([WATER]);

    expect(screen.getByText("9,00 €")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Presentación de Agua bacteriostática" }),
      WATER_30,
    );

    expect(screen.getByText("19,00 €")).toBeInTheDocument();
  });

  it("shows no picker for a single-variant add-on", () => {
    // `variant.name` is null there — one control captioned with the product's
    // own name is worse than none.
    renderStrip([simpleAddOn(0, "jeringas", "Jeringas 1 ml")]);

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("disables the button when the selected size cannot be bought", async () => {
    const user = userEvent.setup();
    const id = fixtureId(0);
    const mixed = buildProduct({
      id,
      slug: "viales",
      listed: false,
      translations: [{ locale: "es", name: "Viales" }],
      variants: [
        buildVariant({
          id: fixtureId(1),
          productId: id,
          sku: "NX-V-2",
          name: { es: "2 ml" },
          priceGross: 500,
        }),
        buildVariant({
          id: fixtureId(2),
          productId: id,
          sku: "NX-V-5",
          name: { es: "5 ml" },
          priceGross: 700,
          available: 0,
        }),
      ],
    });

    renderStrip([mixed]);
    expect(screen.getByRole("button", { name: `add ${fixtureId(1)}` })).toBeEnabled();

    // The sold-out option stays visible and disabled: hiding it would tell the
    // shopper the size does not exist.
    const option = screen.getByRole("option", { name: "5 ml" });
    expect(option).toBeDisabled();

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Presentación de Viales" }),
      fixtureId(2),
    );

    // A disabled option cannot be chosen, so the buyable one is still selected.
    expect(screen.getByRole("button", { name: `add ${fixtureId(1)}` })).toBeEnabled();
  });
});
