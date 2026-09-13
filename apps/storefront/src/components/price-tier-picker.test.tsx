import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toMinor, type PriceTier } from "@nexum/contracts";
import { bestValueQuantity, PriceTierPicker } from "@/components/price-tier-picker";
import esMessages from "../../messages/es.json";

/**
 * The "stock up and save" volume-pricing tiles.
 *
 * WHAT IS ACTUALLY AT RISK. Every figure here is a price the cart will charge,
 * resolved from the same `priceTiers` array through the contract's own
 * resolver. Tiles that computed their own totals, sorted by array position, or
 * rounded a saving the wrong way would advertise one number and take another —
 * which is a consumer-law problem before it is a bug.
 */

function tier(minQuantity: number, unitPriceGross: number): PriceTier {
  return { minQuantity, unitPriceGross: toMinor(unitPriceGross) };
}

function renderPicker(
  tiers: readonly PriceTier[],
  quantity = 1,
  base = 5499,
  onSelectQuantity = vi.fn(),
) {
  const utils = render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <PriceTierPicker
        basePriceGross={toMinor(base)}
        tiers={tiers}
        currency="EUR"
        locale="es"
        quantity={quantity}
        onSelectQuantity={onSelectQuantity}
      />
    </NextIntlClientProvider>,
  );
  return { ...utils, onSelectQuantity };
}

/** Tile text with whitespace collapsed, so assertions read like the rendered tile. */
function tileTexts(): string[] {
  return screen
    .getAllByRole("button")
    .map((tile) => (tile.textContent ?? "").replace(/\s+/g, " ").trim());
}

describe("PriceTierPicker", () => {
  it("renders nothing at all for a variant with no tiers", () => {
    // Which is the overwhelming majority of products. A "stock up and save"
    // section is a promise the product does not make.
    const { container } = renderPicker([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("leads with the quantity-1 tile at the variant's own price", () => {
    renderPicker([tier(2, 4949)]);
    // The base tile is the baseline a shopper checks the headline against, so
    // it is part of the group rather than implied by its absence.
    expect(tileTexts().some((text) => text.includes("1 unidad") && text.includes("54,99"))).toBe(
      true,
    );
  });

  it("multiplies through minor units, never a float", () => {
    renderPicker([tier(3, 4674)]);
    // 4674 × 3 = 14022 minor units. A float path would render 140,22000000000003.
    expect(screen.getByText("140,22 €")).toBeInTheDocument();
  });

  it("states the saving against the BASE unit price, not the previous tile", () => {
    renderPicker([tier(2, 4949), tier(10, 3299)]);
    const texts = tileTexts();
    // 4949/5499 -> 10 % off; 3299/5499 -> 40 % off. Measured against 54,99 both
    // times, because that is the only baseline on screen to check against.
    expect(texts.some((t) => t.includes("2 unidades") && t.includes("10%"))).toBe(true);
    expect(texts.some((t) => t.includes("10 unidades") && t.includes("40%"))).toBe(true);
  });

  it("sorts tiers itself rather than trusting the array order", () => {
    // `resolveUnitPrice` documents the array as order-independent, so tiles
    // rendered in insertion order would be right only by luck.
    renderPicker([tier(10, 3299), tier(2, 4949), tier(5, 3849)]);
    const quantities = tileTexts().map((text) => Number.parseInt(text, 10));
    expect(quantities).toEqual([1, 2, 5, 10]);
  });

  it("marks the tile the CURRENT quantity lands on, by the resolver's own rule", () => {
    // Quantity 7 reaches the 5-tier but not the 10-tier: the highest threshold
    // reached wins, exactly as the cart resolves it.
    renderPicker([tier(2, 4949), tier(5, 3849), tier(10, 3299)], 7);
    const active = screen.getAllByRole("button").filter((tile) => tile.getAttribute("aria-pressed") === "true");
    expect(active).toHaveLength(1);
    expect((active[0]?.textContent ?? "").replace(/\s+/g, " ")).toContain("5 unidades");
  });

  it("marks the base tile when the quantity reaches no tier at all", () => {
    renderPicker([tier(5, 3849)], 3);
    const active = screen.getAllByRole("button").filter((tile) => tile.getAttribute("aria-pressed") === "true");
    expect(active[0]?.textContent ?? "").toContain("1 unidad");
  });

  it("badges only the deepest tier as the best value", () => {
    renderPicker([tier(2, 4949), tier(10, 3299)]);
    const badges = screen.getAllByText("La mejor relación calidad-precio");
    expect(badges).toHaveLength(1);
  });

  it("reports no saving rather than NaN when the base price is zero", () => {
    // Unreachable through the admin form, which requires a price — but a
    // division by zero rendering "NaN %" beside a product is the kind of thing
    // that ships because nobody thought the case was possible.
    renderPicker([tier(2, 0)], 1, 0);
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it("fires onSelectQuantity with the tile's own quantity when clicked", async () => {
    const user = userEvent.setup();
    const { onSelectQuantity } = renderPicker([tier(2, 4949), tier(10, 3299)]);

    await user.click(screen.getByRole("button", { name: /10 unidades/ }));

    expect(onSelectQuantity).toHaveBeenCalledTimes(1);
    expect(onSelectQuantity).toHaveBeenCalledWith(10);
  });
});

describe("bestValueQuantity", () => {
  it("is undefined for a variant with no tiers", () => {
    expect(bestValueQuantity([])).toBeUndefined();
  });

  it("is the highest tier's threshold, regardless of array order", () => {
    expect(bestValueQuantity([tier(10, 3299), tier(2, 4949), tier(5, 3849)])).toBe(10);
  });
});
