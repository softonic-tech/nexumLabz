import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toMinor, type PriceTier } from "@nexum/contracts";
import {
  bestValueQuantity,
  defaultSelectedQuantity,
  PriceTierPicker,
} from "@/components/price-tier-picker";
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
  pinnedBestPriceQuantity?: number,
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
        {...(pinnedBestPriceQuantity === undefined ? {} : { pinnedBestPriceQuantity })}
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
    // Labelled as an EXTRA discount since 2026-11-17 (the client's wording).
    expect(texts.some((t) => t.includes("2 unidades") && t.includes("10 % de descuento extra"))).toBe(true);
    expect(texts.some((t) => t.includes("10 unidades") && t.includes("40 % de descuento extra"))).toBe(true);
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

  it("pins the best-price badge to the given quantity, not the deepest tier", () => {
    // The prop wins over "deepest tier": where the badge goes is a
    // merchandising choice (STACK_DISCOUNT_BEST_PRICE_QUANTITY), not something
    // this component is allowed to second-guess — even on legacy tiers above it.
    renderPicker(
      [tier(2, 4949), tier(3, 4674), tier(5, 3849), tier(10, 3299)],
      1,
      5499,
      vi.fn(),
      5,
    );

    expect(screen.getAllByText("Mejor precio")).toHaveLength(1);
    expect(screen.queryByText("La mejor relación calidad-precio")).not.toBeInTheDocument();

    // The badge is a sibling of its tile's <button>, not a child of it, so the
    // tile it marks is read off the shared wrapper rather than the badge text.
    const badge = screen.getByText("Mejor precio");
    const button = badge.parentElement?.querySelector("button");
    expect(button?.textContent ?? "").toContain("5 unidades");
  });

  it("falls back to the ordinary highest-quantity rule when no tile matches the pin", () => {
    // Defensive: the API always writes every stack-discount tier, so this
    // should not happen in practice, but a mismatched pin must not leave every
    // tile unbadged.
    renderPicker([tier(2, 4949), tier(10, 3299)], 1, 5499, vi.fn(), 5);

    expect(screen.getAllByText("La mejor relación calidad-precio")).toHaveLength(1);
    expect(screen.queryByText("Mejor precio")).not.toBeInTheDocument();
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

describe("defaultSelectedQuantity", () => {
  it("pins to the stack-discount quantity when the product uses it and the tile exists", () => {
    // The schedule since NX-18: 2 and 3 units, pinned to 3.
    const tiers = [tier(2, 4949), tier(3, 4674)];
    expect(defaultSelectedQuantity(tiers, true)).toBe(3);
  });

  it("still pins to 3 when legacy rows above it survive (before the cap migration runs)", () => {
    const tiers = [tier(2, 4949), tier(3, 4674), tier(5, 3849), tier(10, 3299)];
    expect(defaultSelectedQuantity(tiers, true)).toBe(3);
  });

  it("falls back to the highest tier when stack discount is off", () => {
    const tiers = [tier(2, 4949), tier(3, 4674), tier(5, 3849), tier(10, 3299)];
    expect(defaultSelectedQuantity(tiers, false)).toBe(10);
  });

  it("falls back to the highest tier when the pinned quantity has no matching tile", () => {
    const tiers = [tier(2, 4949), tier(10, 3299)];
    expect(defaultSelectedQuantity(tiers, true)).toBe(10);
  });

  it("defaults to 1 with no tiers at all, whatever the flag says", () => {
    expect(defaultSelectedQuantity([], true)).toBe(1);
    expect(defaultSelectedQuantity([], false)).toBe(1);
  });
});
