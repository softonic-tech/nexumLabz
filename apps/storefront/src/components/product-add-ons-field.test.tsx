import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { PublicProduct } from "@nexum/contracts";
import {
  addOnQuantity,
  defaultAddOnSelection,
  ProductAddOnsField,
  type AddOnSelection,
} from "@/components/product-add-ons-field";
import { buildCategory, buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

/**
 * The add-on picker inside the buy column.
 *
 * WHAT IS ACTUALLY AT RISK. The cart takes a VARIANT uuid, so an add-on offered
 * without a visible choice adds whichever variant sorted first and charges for
 * it. And an add-on that is FREE in one size and paid in another is making an
 * offer the shopper cannot see unless both sizes are on screen — which is why
 * every variant is rendered rather than collapsed into a dropdown.
 */

const WATER_ID = fixtureId(0);
const WATER_3 = fixtureId(1);
const WATER_10 = fixtureId(2);

const CONSUMABLES = buildCategory({
  id: fixtureId(4),
  slug: "consumibles",
  name: { es: "Consumibles", en: "Consumables" },
});

/** Bacteriostatic water: 3 ml free, 10 ml paid — the case this all exists for. */
function water(overrides: { available10?: number } = {}): PublicProduct {
  return buildProduct({
    id: WATER_ID,
    slug: "agua-bacteriostatica",
    listed: false,
    categories: [CONSUMABLES],
    translations: [{ locale: "es", name: "Agua bacteriostática" }],
    variants: [
      buildVariant({
        id: WATER_3,
        productId: WATER_ID,
        sku: "NX-BW-3",
        name: { es: "3 ml" },
        priceGross: 0,
      }),
      buildVariant({
        id: WATER_10,
        productId: WATER_ID,
        sku: "NX-BW-10",
        name: { es: "10 ml" },
        priceGross: 845,
        available: overrides.available10 ?? 6,
      }),
    ],
  });
}

function simple(slot: number, slug: string, name: string, categories = [CONSUMABLES]) {
  const id = fixtureId(slot);
  return buildProduct({
    id,
    slug,
    listed: false,
    categories,
    translations: [{ locale: "es", name }],
    variants: [buildVariant({ id: fixtureId(slot + 1), productId: id, sku: `NX-${slug}` })],
  });
}

/** Selection is lifted in production, so the harness owns it here too. */
function renderField(addOns: readonly PublicProduct[], initial: readonly AddOnSelection[] = []) {
  const seen: AddOnSelection[][] = [];

  function Harness() {
    const [selected, setSelected] = useState<readonly AddOnSelection[]>(initial);
    return (
      <ProductAddOnsField
        addOns={addOns}
        locale="es"
        selected={selected}
        onChange={(next) => {
          seen.push([...next]);
          setSelected(next);
        }}
      />
    );
  }

  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <Harness />
    </NextIntlClientProvider>,
  );

  return { latest: () => seen.at(-1) ?? [] };
}

describe("ProductAddOnsField", () => {
  it("renders nothing when the product offers no add-ons", () => {
    const { container } = render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <ProductAddOnsField addOns={[]} locale="es" selected={[]} onChange={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("reports the product AND the variant when a single-variant add-on is ticked", () => {
    const { latest } = renderField([simple(0, "jeringas", "Jeringas 1 ml")]);
    return userEvent.click(screen.getByRole("checkbox", { name: /Jeringas 1 ml/ })).then(() => {
      expect(latest()).toEqual([{ productId: fixtureId(0), variantId: fixtureId(1) }]);
    });
  });

  it("unticking a single-variant add-on removes it again", async () => {
    const { latest } = renderField([simple(0, "jeringas", "Jeringas 1 ml")]);
    const box = screen.getByRole("checkbox", { name: /Jeringas 1 ml/ });

    await userEvent.click(box);
    await userEvent.click(box);

    expect(latest()).toEqual([]);
  });

  it("uses a checkbox, not a radio group, when there is only one variant", () => {
    // A radio pair of "yes" and "no thanks" for a single option is a checkbox
    // wearing two controls.
    renderField([simple(0, "jeringas", "Jeringas 1 ml")]);

    expect(screen.getByRole("checkbox")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("shows EVERY variant of a multi-variant add-on, never a dropdown", () => {
    // THE POINT OF THE WHOLE CHANGE. A `<select>` hides the free size behind
    // the paid one, so the shopper cannot see what they are being given.
    renderField([water()]);

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /3 ml/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /10 ml/ })).toBeInTheDocument();
  });

  it("renders a zero price as FREE, never as 0,00 €", () => {
    renderField([water()]);

    expect(screen.getByText("Gratis")).toBeInTheDocument();
    expect(screen.queryByText(/0,00/)).not.toBeInTheDocument();
    // The paid size still shows its money.
    expect(screen.getByText("8,45 €")).toBeInTheDocument();
  });

  it("reports the variant whose radio was chosen", async () => {
    const { latest } = renderField([water()]);

    await userEvent.click(screen.getByRole("radio", { name: /10 ml/ }));

    expect(latest()).toEqual([{ productId: WATER_ID, variantId: WATER_10 }]);
  });

  it("offers an explicit way to decline, which a pre-selected add-on needs", async () => {
    // There is no way to untick a radio. Without this option a default could
    // never be refused — which would make it compulsory, and it is not.
    const { latest } = renderField([water()], [{ productId: WATER_ID, variantId: WATER_3 }]);

    await userEvent.click(screen.getByRole("radio", { name: "No, gracias" }));

    expect(latest()).toEqual([]);
  });

  it("arrives with the pre-selected variant checked", () => {
    renderField([water()], [{ productId: WATER_ID, variantId: WATER_3 }]);

    expect(screen.getByRole("radio", { name: /3 ml/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: "No, gracias" })).not.toBeChecked();
  });

  it("disables a variant that cannot be bought instead of hiding it", () => {
    // Hiding it makes the range look smaller than it is; disabling says "this
    // exists, just not today".
    renderField([water({ available10: 0 })]);

    expect(screen.getByRole("radio", { name: /10 ml/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /3 ml/ })).toBeEnabled();
  });

  it("groups by the add-on's own category once there is more than one kind", () => {
    const tools = buildCategory({
      id: fixtureId(5),
      slug: "material",
      name: { es: "Material", en: "Equipment" },
    });
    renderField([simple(0, "jeringas", "Jeringas 1 ml"), simple(2, "viales", "Viales", [tools])]);

    expect(screen.getByText("Consumibles")).toBeInTheDocument();
    expect(screen.getByText("Material")).toBeInTheDocument();
  });

  it("does not dress a single kind up as a taxonomy", () => {
    renderField([simple(0, "jeringas", "Jeringas 1 ml")]);
    expect(screen.queryByText("Consumibles")).not.toBeInTheDocument();
  });

  it("keeps an uncategorised add-on rather than dropping it", () => {
    renderField([simple(0, "jeringas", "Jeringas 1 ml"), simple(2, "viales", "Viales", [])]);

    expect(screen.getByRole("checkbox", { name: /Viales/ })).toBeInTheDocument();
    expect(screen.getByText("Otros complementos")).toBeInTheDocument();
  });
});

describe("defaultAddOnSelection", () => {
  /** A host product that pre-selects one of the water variants. */
  function host(defaultVariantId: string | null): PublicProduct {
    return buildProduct({
      id: fixtureId(3),
      slug: "retatrutide",
      addOns: [{ id: WATER_ID, slug: "agua-bacteriostatica", sortOrder: 0, defaultVariantId }],
    });
  }

  it("pre-selects the variant the operator nominated", () => {
    expect(defaultAddOnSelection(host(WATER_3), [water()])).toEqual([
      { productId: WATER_ID, variantId: WATER_3 },
    ]);
  });

  it("selects nothing when the edge nominates nothing", () => {
    expect(defaultAddOnSelection(host(null), [water()])).toEqual([]);
  });

  it("DROPS a default whose variant cannot be bought", () => {
    // The API returns the operator's stored choice without checking today's
    // stock — deliberately, because that check would cost a join per add-on on
    // every catalogue read. Pre-ticking a sold-out freebie would promise
    // something the add button then refuses.
    const soldOut = water({ available10: 0 });
    expect(defaultAddOnSelection(host(WATER_10), [soldOut])).toEqual([]);
  });

  it("ignores a default for an add-on this page is not offering", () => {
    // `fetchAddOns` filters and caps, so the refs and the resolved products can
    // legitimately disagree.
    expect(defaultAddOnSelection(host(WATER_3), [])).toEqual([]);
  });

  it("ignores a default naming a variant that no longer exists", () => {
    expect(defaultAddOnSelection(host(fixtureId(5)), [water()])).toEqual([]);
  });
});

describe("addOnQuantity", () => {
  it("gives a FREE add-on once per vial — three vials, three free waters", () => {
    expect(addOnQuantity([water()], { productId: WATER_ID, variantId: WATER_3 }, 3)).toBe(3);
  });

  it("keeps a PAID add-on at one, whatever the vial count", () => {
    expect(addOnQuantity([water()], { productId: WATER_ID, variantId: WATER_10 }, 3)).toBe(1);
  });

  it("caps a free add-on at its own stock, so a short supply does not fail the whole add", () => {
    const short = buildProduct({
      id: WATER_ID,
      slug: "agua-bacteriostatica",
      variants: [buildVariant({ id: WATER_3, productId: WATER_ID, sku: "NX-BW-3", priceGross: 0, available: 2 })],
    });
    expect(addOnQuantity([short], { productId: WATER_ID, variantId: WATER_3 }, 3)).toBe(2);
  });

  it("does not cap a free add-on that may be backordered", () => {
    const backorder = buildProduct({
      id: WATER_ID,
      slug: "agua-bacteriostatica",
      variants: [
        buildVariant({ id: WATER_3, productId: WATER_ID, sku: "NX-BW-3", priceGross: 0, available: 0, allowBackorder: true }),
      ],
    });
    expect(addOnQuantity([backorder], { productId: WATER_ID, variantId: WATER_3 }, 3)).toBe(3);
  });

  it("falls back to one for a selection it cannot resolve", () => {
    expect(addOnQuantity([], { productId: WATER_ID, variantId: WATER_3 }, 3)).toBe(1);
  });
});
