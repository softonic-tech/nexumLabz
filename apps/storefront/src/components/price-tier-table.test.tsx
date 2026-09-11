import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toMinor, type PriceTier } from "@nexum/contracts";
import { PriceTierTable } from "@/components/price-tier-table";
import esMessages from "../../messages/es.json";

/**
 * The volume pricing table.
 *
 * WHAT IS ACTUALLY AT RISK. Every figure here is a price the cart will charge,
 * resolved from the same `priceTiers` array through the contract's own
 * resolver. A table that computed its own totals, sorted by array position, or
 * rounded a saving the wrong way would advertise one number and take another —
 * which is a consumer-law problem before it is a bug.
 */

function tier(minQuantity: number, unitPriceGross: number): PriceTier {
  return { minQuantity, unitPriceGross: toMinor(unitPriceGross) };
}

function renderTable(tiers: readonly PriceTier[], quantity = 1, base = 5499) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <PriceTierTable
        basePriceGross={toMinor(base)}
        tiers={tiers}
        currency="EUR"
        locale="es"
        quantity={quantity}
      />
    </NextIntlClientProvider>,
  );
}

/** Row text with whitespace collapsed, so assertions read like the rendered row. */
function rowTexts(): string[] {
  return screen
    .getAllByRole("row")
    .map((row) => (row.textContent ?? "").replace(/\s+/g, " ").trim());
}

describe("PriceTierTable", () => {
  it("renders nothing at all for a variant with no tiers", () => {
    // Which is the overwhelming majority of products. A one-row "volume
    // pricing" table is a promise the product does not make.
    const { container } = renderTable([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("leads with the quantity-1 row at the variant's own price", () => {
    renderTable([tier(2, 4949)]);
    // The base row is the baseline a shopper checks the headline against, so it
    // is part of the table rather than implied by its absence.
    expect(rowTexts().some((text) => text.includes("1 unidad") && text.includes("54,99"))).toBe(
      true,
    );
  });

  it("multiplies through minor units, never a float", () => {
    renderTable([tier(3, 4674)]);
    // 4674 × 3 = 14022 minor units. A float path would render 140,22000000000003.
    expect(screen.getByText("140,22 €")).toBeInTheDocument();
  });

  it("states the saving against the BASE unit price, not the previous row", () => {
    renderTable([tier(2, 4949), tier(10, 3299)]);
    const texts = rowTexts();
    // 4949/5499 -> 10 % off; 3299/5499 -> 40 % off. Measured against 54,99 both
    // times, because that is the only baseline on screen to check against.
    expect(texts.some((t) => t.includes("2 unidades") && t.includes("10 %"))).toBe(true);
    expect(texts.some((t) => t.includes("10 unidades") && t.includes("40 %"))).toBe(true);
  });

  it("sorts tiers itself rather than trusting the array order", () => {
    // `resolveUnitPrice` documents the array as order-independent, so a table
    // that rendered insertion order would be right only by luck.
    renderTable([tier(10, 3299), tier(2, 4949), tier(5, 3849)]);
    const quantities = rowTexts()
      .slice(1) // drop the header row
      .map((text) => Number.parseInt(text, 10));
    expect(quantities).toEqual([1, 2, 5, 10]);
  });

  it("marks the row the CURRENT quantity lands on, by the resolver's own rule", () => {
    // Quantity 7 reaches the 5-tier but not the 10-tier: the highest threshold
    // reached wins, exactly as the cart resolves it.
    renderTable([tier(2, 4949), tier(5, 3849), tier(10, 3299)], 7);
    const current = screen.getAllByRole("row").filter((row) => row.getAttribute("aria-current") === "true");
    expect(current).toHaveLength(1);
    expect((current[0]?.textContent ?? "").replace(/\s+/g, " ")).toContain("5 unidades");
  });

  it("marks the base row when the quantity reaches no tier at all", () => {
    renderTable([tier(5, 3849)], 3);
    const current = screen.getAllByRole("row").filter((row) => row.getAttribute("aria-current") === "true");
    expect((current[0]?.textContent ?? "")).toContain("1 unidad");
  });

  it("badges only the deepest tier as the best price", () => {
    renderTable([tier(2, 4949), tier(10, 3299)]);
    const badges = screen.getAllByText("Mejor precio");
    expect(badges).toHaveLength(1);
    expect(badges[0]?.closest("tr")?.textContent).toContain("10 unidades");
  });

  it("reports no saving rather than NaN when the base price is zero", () => {
    // Unreachable through the admin form, which requires a price — but a
    // division by zero rendering "NaN %" beside a product is the kind of thing
    // that ships because nobody thought the case was possible.
    renderTable([tier(2, 0)], 1, 0);
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });
});
