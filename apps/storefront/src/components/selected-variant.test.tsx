import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SelectedVariantProvider, useSelectedVariant } from "@/components/selected-variant";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

/**
 * The page-scoped selection the hero image and the purchase panel BOTH read.
 *
 * The point of holding it here rather than in either consumer is that the
 * picture and the price can never name different SKUs — so the tests below are
 * about one selection reaching two consumers, not about how either renders.
 */

const TEN = buildVariant({ id: fixtureId(1), sku: "NX-10", priceGross: 3450, available: 5 });
const TWENTY = buildVariant({ id: fixtureId(2), sku: "NX-20", priceGross: 5900, available: 3 });

/** Two independent consumers, exactly as the page has two. */
function Probe({ label }: { readonly label: string }) {
  const { selected, select, variants, hasChosen } = useSelectedVariant();
  return (
    <div>
      <span>{`${label}:${selected?.sku ?? "none"}:${hasChosen ? "chosen" : "unchosen"}`}</span>
      {variants.map((variant) => (
        <button key={`${label}-${variant.id}`} type="button" onClick={() => select(variant.id)}>
          {`${label} ${variant.sku}`}
        </button>
      ))}
    </div>
  );
}

describe("SelectedVariantProvider", () => {
  it("previews a variant that can actually be bought, unchosen, before anyone clicks", () => {
    const product = buildProduct({
      variants: [buildVariant({ id: fixtureId(1), sku: "NX-10", available: 0 }), TWENTY],
    });

    render(
      <SelectedVariantProvider variants={product.variants}>
        <Probe label="a" />
      </SelectedVariantProvider>,
    );

    // The PREVIEW skips the sold-out row (so the price/stock line has something
    // honest to show), but nothing has been ACTIVELY chosen yet — a multi-variant
    // product starts unchosen on purpose, which is what makes a consumer's
    // "requires an explicit choice" gate mean something.
    expect(screen.getByText("a:NX-20:unchosen")).toBeInTheDocument();
  });

  it("marks a single-variant product as already chosen — there is no real choice to make", () => {
    const product = buildProduct({ variants: [TEN] });

    render(
      <SelectedVariantProvider variants={product.variants}>
        <Probe label="a" />
      </SelectedVariantProvider>,
    );

    expect(screen.getByText("a:NX-10:chosen")).toBeInTheDocument();
  });

  it("moves BOTH consumers, and flips to chosen, on a single click", async () => {
    const product = buildProduct({ variants: [TEN, TWENTY] });

    render(
      <SelectedVariantProvider variants={product.variants}>
        <Probe label="hero" />
        <Probe label="panel" />
      </SelectedVariantProvider>,
    );

    expect(screen.getByText("hero:NX-10:unchosen")).toBeInTheDocument();
    expect(screen.getByText("panel:NX-10:unchosen")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "panel NX-20" }));

    // The hero followed a click that happened in the other column. That is the
    // whole reason this provider exists.
    expect(screen.getByText("hero:NX-20:chosen")).toBeInTheDocument();
    expect(screen.getByText("panel:NX-20:chosen")).toBeInTheDocument();
  });

  it("throws outside the provider rather than rendering a silent default", () => {
    // A consumer that fell back to "the first variant" would be a hero image and
    // a buy button quietly disagreeing about which SKU is on screen.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe label="orphan" />)).toThrow(/SelectedVariantProvider/);
    consoleError.mockRestore();
  });
});
