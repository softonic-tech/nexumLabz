import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { PublicProduct } from "@nexum/contracts";
import {
  ProductAddOnsField,
  type AddOnSelection,
} from "@/components/product-add-ons-field";
import { buildCategory, buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

/**
 * The add-on picker inside the buy column.
 *
 * WHAT IS ACTUALLY AT RISK. The cart takes a VARIANT uuid, so an add-on offered
 * without a size choice adds whichever variant sorted first and charges for it.
 * That is the behaviour the picker tests below protect — and the reason a
 * multi-variant add-on gets a control here even when its variants carry no
 * labels, which is the opposite of what the product's own picker does.
 */

const WATER_ID = fixtureId(0);
const WATER_10 = fixtureId(1);
const WATER_30 = fixtureId(2);

const CONSUMABLES = buildCategory({
  id: fixtureId(4),
  slug: "consumibles",
  name: { es: "Consumibles", en: "Consumables" },
});

function water(): PublicProduct {
  return buildProduct({
    id: WATER_ID,
    slug: "agua-bacteriostatica",
    listed: false,
    categories: [CONSUMABLES],
    translations: [{ locale: "es", name: "Agua bacteriostática" }],
    variants: [
      buildVariant({ id: WATER_10, productId: WATER_ID, sku: "NX-BW-10", name: { es: "10 ml" }, priceGross: 900 }),
      buildVariant({ id: WATER_30, productId: WATER_ID, sku: "NX-BW-30", name: { es: "30 ml" }, priceGross: 1900 }),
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

/**
 * Selection is LIFTED to the panel in production, so the harness owns it here
 * too: a test that passed a frozen array would never see the component's own
 * change semantics, which is the entire surface worth testing.
 */
function renderField(addOns: readonly PublicProduct[]) {
  const seen: AddOnSelection[][] = [];

  function Harness() {
    const [selected, setSelected] = useState<readonly AddOnSelection[]>([]);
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
    // Which is most products — and a heading over an empty box reads as a
    // failure on a page that is otherwise complete.
    const { container } = render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <ProductAddOnsField addOns={[]} locale="es" selected={[]} onChange={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("reports the product AND the variant when one is ticked", async () => {
    const { latest } = renderField([simple(0, "jeringas", "Jeringas 1 ml")]);

    await userEvent.click(screen.getByRole("checkbox", { name: /Jeringas 1 ml/ }));

    expect(latest()).toEqual([{ productId: fixtureId(0), variantId: fixtureId(1) }]);
  });

  it("unticking removes it again", async () => {
    const { latest } = renderField([simple(0, "jeringas", "Jeringas 1 ml")]);
    const box = screen.getByRole("checkbox", { name: /Jeringas 1 ml/ });

    await userEvent.click(box);
    await userEvent.click(box);

    expect(latest()).toEqual([]);
  });

  it("offers a real size choice for a multi-variant add-on", async () => {
    // The only place this product is ever offered, so a hidden default would
    // charge for a size nobody chose.
    renderField([water()]);
    expect(
      screen.getByRole("combobox", { name: "Presentación de Agua bacteriostática" }),
    ).toBeInTheDocument();
  });

  it("shows no size control for a single-variant add-on", () => {
    renderField([simple(0, "jeringas", "Jeringas 1 ml")]);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("ticks the CHOSEN size, not the cheapest, once a size has been picked", async () => {
    const { latest } = renderField([water()]);

    await userEvent.click(screen.getByRole("checkbox", { name: /Agua bacteriostática/ }));
    expect(latest()).toEqual([{ productId: WATER_ID, variantId: WATER_10 }]);

    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Presentación de Agua bacteriostática" }),
      WATER_30,
    );

    expect(latest()).toEqual([{ productId: WATER_ID, variantId: WATER_30 }]);
  });

  it("does NOT tick an add-on merely because its size was changed", async () => {
    // Comparing sizes is not buying. Auto-ticking here would put something in
    // the basket that the shopper never agreed to.
    const { latest } = renderField([water()]);

    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Presentación de Agua bacteriostática" }),
      WATER_30,
    );

    expect(latest()).toEqual([]);
    expect(screen.getByRole("checkbox", { name: /Agua bacteriostática/ })).not.toBeChecked();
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
    // A product with no category is a content gap, not a reason to make it
    // unbuyable — which is what filtering it out would quietly do.
    renderField([simple(0, "jeringas", "Jeringas 1 ml"), simple(2, "viales", "Viales", [])]);

    expect(screen.getByRole("checkbox", { name: /Viales/ })).toBeInTheDocument();
    expect(screen.getByText("Otros complementos")).toBeInTheDocument();
  });
});
