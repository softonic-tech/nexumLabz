import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Promotion, PublicProduct, PublicProductVariant } from "@nexum/contracts";
import { ProductPurchasePanel } from "@/components/product-purchase-panel";
import { SelectedVariantProvider } from "@/components/selected-variant";
import { buildMedia, buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

/**
 * The variant picker.
 *
 * WHY THIS COMPONENT HAS A SUITE OF ITS OWN. Before it existed the detail page
 * sold the first purchasable variant and offered no way to reach the others, so
 * a three-size product had two SKUs no customer could ever buy — inventory that
 * was silently unsellable, with nothing failing anywhere.
 */

/**
 * THE SEAM IS NOW THE CART HOOK, not a stand-in button.
 *
 * The panel used to delegate to `<AddToCart>`, so a test could read the target
 * variant off an attribute without the cart existing. The buy column owns its
 * own button — one button adds the product AND the chosen add-ons — so what is
 * worth asserting is the sequence of `add` calls it makes, which is exactly
 * what the shopper is charged for.
 */
// TYPED WITH THE REAL SIGNATURE, which `CartContextValue.add` declares as
// `(variantId, quantity?) => Promise<void>`. An untyped `vi.fn(async () => {})`
// records calls as ZERO-LENGTH tuples, so `mock.calls[n][0]` is a type error —
// and `toHaveBeenCalledWith` silently hides that by never indexing them.
const { addMock } = vi.hoisted(() => ({
  addMock: vi.fn<(variantId: string, quantity?: number) => Promise<void>>(async () => {}),
}));

vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({ add: addMock }),
  MAX_LINE_QUANTITY: 99,
}));

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

beforeEach(() => {
  pushMock.mockClear();
  addMock.mockClear();
  addMock.mockImplementation(async () => {});
});

/** Click the one button, and report what reached the cart. */
async function addToCart(): Promise<void> {
  await userEvent.click(screen.getByTestId("add-to-cart"));
}

function variants(...specs: Parameters<typeof buildVariant>[0][]): readonly PublicProductVariant[] {
  return buildProduct({ variants: specs.map((spec) => buildVariant(spec)) }).variants;
}

/**
 * The selection lives in `SelectedVariantProvider` rather than in this panel,
 * because the price, the stock line and the buy button all follow one choice and
 * two `useState`s in two places is how they stop agreeing. (It was ALSO read by
 * the hero image once; the hero now shows the product's own photograph and no
 * longer follows anything, but the provider is still the right home for a
 * selection several controls read.)
 *
 * The panel takes the whole product for the option thumbnails: `variantMedia`
 * owns "this variant's image, or the product's" and is tested for it.
 */
function renderPanel(
  list: readonly PublicProductVariant[],
  productOverrides: Parameters<typeof buildProduct>[0] = {},
  addOns: readonly PublicProduct[] = [],
  promotion: Promotion | null = null,
) {
  // The product carries the SAME variants when there are any, so the option
  // thumbnails resolve. When there are none it keeps the fixture's default one:
  // `publicProductSchema` requires at least one variant, so a zero-variant
  // product is not a shape the contract can express — and the empty case here is
  // about the PROVIDER's list, which is what the panel actually reads.
  const product = buildProduct(
    list.length > 0 ? { variants: [...list], ...productOverrides } : productOverrides,
  );
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <SelectedVariantProvider variants={list}>
        <ProductPurchasePanel locale="es" product={product} addOns={addOns} promotion={promotion} />
      </SelectedVariantProvider>
    </NextIntlClientProvider>,
  );
}

const TEN_MG = {
  id: "11111111-1111-4111-8111-111111111111",
  sku: "NX-10",
  name: { es: "10 mg", en: "10 mg" },
  priceGross: 3450,
  available: 5,
} as const;

const TWENTY_MG = {
  id: "22222222-2222-4222-8222-222222222222",
  sku: "NX-20",
  name: { es: "20 mg", en: "20 mg" },
  priceGross: 5900,
  available: 3,
} as const;

describe("ProductPurchasePanel", () => {
  it("renders no picker for a single-variant product", () => {
    // `variant.name === null` is the contract saying there is nothing to choose
    // between; one radio labelled with the product's own name is worse than none.
    renderPanel(variants({ name: null }));
    expect(screen.queryByRole("button", { name: /10 mg/ })).not.toBeInTheDocument();
    expect(screen.getByTestId("add-to-cart")).toBeInTheDocument();
  });

  it("goes straight to checkout once everything is in the basket, and stays put on a failed add", async () => {
    renderPanel(variants({ name: null }));
    await addToCart();
    expect(pushMock).toHaveBeenCalledWith("/checkout");

    pushMock.mockClear();
    addMock.mockRejectedValueOnce(new Error("network"));
    await addToCart();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("offers EVERY active variant, and switching one changes the price and the cart target", async () => {
    const list = variants(TEN_MG, TWENTY_MG);
    renderPanel(list);

    // Nothing is pre-chosen for a multi-variant product — see "mandatory
    // variant selection" below — so the flow here picks 10 mg before buying it.
    await userEvent.click(screen.getByRole("button", { name: /10 mg/ }));
    expect(screen.getByTestId("selected-price")).toHaveTextContent("34,50");
    await addToCart();
    expect(addMock).toHaveBeenCalledWith(TEN_MG.id, 1);

    await userEvent.click(screen.getByRole("button", { name: /20 mg/ }));

    expect(screen.getByTestId("selected-price")).toHaveTextContent("59,00");
    await addToCart();
    expect(addMock).toHaveBeenLastCalledWith(TWENTY_MG.id, 1);
  });

  it("previews a variant that can actually be bought, before anyone has chosen one", async () => {
    // Landing on a page whose cheapest SKU is sold out must not present a dead
    // preview; the price/stock preview skips to the first buyable one. Buying
    // it still requires the explicit click — see "mandatory variant selection".
    const list = variants(
      { ...TEN_MG, available: 0 },
      TWENTY_MG,
    );
    renderPanel(list);

    expect(screen.getByTestId("selected-price")).toHaveTextContent("59,00");

    await userEvent.click(screen.getByRole("button", { name: /20 mg/ }));
    await addToCart();
    expect(addMock).toHaveBeenCalledWith(TWENTY_MG.id, 1);
  });

  it("disables an unbuyable variant's option instead of hiding it", async () => {
    // Hiding it makes the range look smaller than it is; disabling it says
    // "this exists, just not today".
    renderPanel(variants(TEN_MG, { ...TWENTY_MG, available: 0 }));
    expect(screen.getByRole("button", { name: /20 mg/ })).toBeDisabled();
  });

  it("marks NO option as pressed until the shopper actually picks one", () => {
    // The preview variant behind the price/stock line must not be drawn as
    // chosen — that would visually claim a decision nobody made yet.
    renderPanel(variants(TEN_MG, TWENTY_MG));
    expect(screen.getByRole("button", { name: /10 mg/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /20 mg/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("marks the CLICKED option with aria-pressed, once one is actually chosen", async () => {
    renderPanel(variants(TEN_MG, TWENTY_MG));
    await userEvent.click(screen.getByRole("button", { name: /10 mg/ }));
    expect(screen.getByRole("button", { name: /10 mg/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /20 mg/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("distinguishes sold out from backorder — they are not the same answer", () => {
    renderPanel(variants({ name: null, available: 0, allowBackorder: false }));
    expect(screen.getByText(/Agotado/)).toBeInTheDocument();
  });

  it("says 'on backorder' when the API says stock can still be promised", () => {
    renderPanel(variants({ name: null, available: 0, allowBackorder: true }));
    expect(screen.getByText(/Bajo pedido/)).toBeInTheDocument();
    expect(screen.getByTestId("add-to-cart")).not.toBeDisabled();
  });

  it("blocks the buy button when nothing about the variant is purchasable", () => {
    renderPanel(variants({ name: null, available: 0, allowBackorder: false }));
    expect(screen.getByTestId("add-to-cart")).toBeDisabled();
  });

  it("shows a compare-at price only when it is genuinely higher", () => {
    renderPanel(variants({ name: null, priceGross: 3450, compareAtGross: 4500 }));
    // 45,00 is the COMPARE-AT; the headline is 34,50. A single-variant fixture
    // draws no option picker, so this figure appears exactly once and needs no
    // scoping — unlike the headline assertions above.
    expect(screen.getByText(/45,00/)).toBeInTheDocument();
  });

  it("hides a compare-at price that is not actually a discount", () => {
    // A struck-through price equal to (or below) the price being charged is a
    // false saving claim, which EU consumer law treats as a representation.
    renderPanel(variants({ name: null, priceGross: 3450, compareAtGross: 3450 }));
    expect(screen.queryByText(/34,50/)).toBeInTheDocument();
    expect(screen.getAllByText(/34,50/)).toHaveLength(1);
  });

  it("defaults the quantity to the BEST-VALUE tier, not to 1", async () => {
    // The "stock up and save" tiles exist to be pre-selected: a shopper who
    // never touches the quantity control should still land on the deepest
    // discount the variant offers, not the smallest possible order.
    renderPanel(
      variants({
        ...TEN_MG,
        priceTiers: [
          { minQuantity: 2, unitPriceGross: 3000 },
          { minQuantity: 5, unitPriceGross: 2500 },
        ],
      }),
    );

    // 5 units at 25,00 € each = 125,00 €.
    expect(screen.getByTestId("line-total")).toHaveTextContent("125,00");
    await addToCart();
    expect(addMock).toHaveBeenCalledWith(TEN_MG.id, 5);
  });

  it("defaults the quantity to 1 for a variant with no tiers at all", async () => {
    renderPanel(variants(TEN_MG));

    expect(screen.queryByTestId("line-total")).not.toBeInTheDocument();
    await addToCart();
    expect(addMock).toHaveBeenCalledWith(TEN_MG.id, 1);
  });

  it("pins the default quantity and the \"Mejor precio\" badge to the stack-discount tier", async () => {
    // The pin is a merchandising choice this panel passes through
    // (STACK_DISCOUNT_BEST_PRICE_QUANTITY, 3 units since NX-18), not something
    // it is allowed to recompute — hence "Mejor precio", not the generic badge.
    renderPanel(
      variants({
        ...TEN_MG,
        priceTiers: [
          { minQuantity: 2, unitPriceGross: 3105 },
          { minQuantity: 3, unitPriceGross: 2933 },
        ],
      }),
      { stackDiscountEnabled: true },
    );

    expect(screen.getByText("Mejor precio")).toBeInTheDocument();
    expect(screen.queryByText("La mejor relación calidad-precio")).not.toBeInTheDocument();

    await addToCart();
    expect(addMock).toHaveBeenCalledWith(TEN_MG.id, 3);
  });

  it("renders nothing at all rather than throwing on an empty variant list", () => {
    // Unreachable under `variants.min(1)`, but a component that asserts is a
    // component that takes the whole page down when the contract slips.
    const { container } = renderPanel([]);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ProductPurchasePanel — mandatory variant selection", () => {
  it("disables the buy button until the shopper picks a concentration", () => {
    // Before this, a multi-variant product silently bought whichever SKU
    // sorted first purchasable — a customer could add to cart without ever
    // touching the picker.
    renderPanel(variants(TEN_MG, TWENTY_MG));
    expect(screen.getByTestId("add-to-cart")).toBeDisabled();
  });

  it("names the reason in words, not just a disabled button", () => {
    renderPanel(variants(TEN_MG, TWENTY_MG));
    expect(screen.getByText(/Elige una concentración/)).toBeInTheDocument();
  });

  it("enables the buy button once a concentration is picked, and drops the hint", async () => {
    renderPanel(variants(TEN_MG, TWENTY_MG));

    await userEvent.click(screen.getByRole("button", { name: /10 mg/ }));

    expect(screen.getByTestId("add-to-cart")).not.toBeDisabled();
    expect(screen.queryByText(/Elige una concentración/)).not.toBeInTheDocument();
  });

  it("never blocks a single-variant product — there is no real choice to make", () => {
    renderPanel(variants({ name: null }));
    expect(screen.getByTestId("add-to-cart")).not.toBeDisabled();
    expect(screen.queryByText(/Elige una concentración/)).not.toBeInTheDocument();
  });

  it("does not block on an unlabelled multi-variant picker — there is nothing to click", () => {
    // `showPicker` requires at least one real label; unlabelled variant data
    // renders no picker at all, so gating on a click here would be a dead end
    // with no way to ever satisfy it.
    renderPanel(variants({ ...TEN_MG, name: null }, { ...TWENTY_MG, name: null }));
    expect(screen.queryByRole("button", { name: /mg/ })).not.toBeInTheDocument();
    expect(screen.getByTestId("add-to-cart")).not.toBeDisabled();
  });
});

describe("ProductPurchasePanel — a pre-selected add-on", () => {
  const WATER_ID = fixtureId(3);
  const WATER_FREE = fixtureId(4);

  /** Bacteriostatic water whose 3 ml is free. */
  function water(available = 6) {
    return buildProduct({
      id: WATER_ID,
      slug: "agua-bacteriostatica",
      listed: false,
      translations: [{ locale: "es", name: "Agua bacteriostática" }],
      variants: [
        buildVariant({
          id: WATER_FREE,
          productId: WATER_ID,
          sku: "NX-BW-3",
          priceGross: 0,
          available,
        }),
      ],
    });
  }

  it("arrives already ticked, without the shopper doing anything", async () => {
    // THE WIRING, not the rule. `defaultAddOnSelection` is tested on its own;
    // this proves the panel actually seeds its state from it — the panel held
    // an empty array here until the host's edges were read.
    renderPanel(
      variants({ name: null }),
      {
        addOns: [
          {
            id: WATER_ID,
            slug: "agua-bacteriostatica",
            sortOrder: 0,
            defaultVariantId: WATER_FREE,
          },
        ],
      },
      [water()],
    );

    expect(screen.getByRole("checkbox", { name: /Agua bacteriostática/ })).toBeChecked();
  });

  it("adds the pre-selected add-on with the SAME button, after the product", async () => {
    // One decision, one button — and the product first, so a failure part-way
    // leaves the basket holding the thing they came for.
    const list = variants({ name: null });
    renderPanel(
      list,
      {
        addOns: [
          { id: WATER_ID, slug: "agua-bacteriostatica", sortOrder: 0, defaultVariantId: WATER_FREE },
        ],
      },
      [water()],
    );

    await addToCart();

    expect(addMock).toHaveBeenCalledTimes(2);
    expect(addMock.mock.calls[0]?.[0]).toBe(list[0]?.id);
    expect(addMock.mock.calls[1]?.[0]).toBe(WATER_FREE);
  });

  it("adds one FREE water per vial — the 3-vial promo gets three", async () => {
    // Client report (2026-11-03): buying the 2- or 3-vial promo put ONE free
    // water in the basket. The freebie is per vial.
    const list = variants({
      name: null,
      priceTiers: [
        { minQuantity: 2, unitPriceGross: 3105 },
        { minQuantity: 3, unitPriceGross: 2933 },
      ],
    });
    renderPanel(
      list,
      {
        stackDiscountEnabled: true,
        addOns: [
          { id: WATER_ID, slug: "agua-bacteriostatica", sortOrder: 0, defaultVariantId: WATER_FREE },
        ],
      },
      [water()],
    );

    await addToCart();

    expect(addMock.mock.calls).toEqual([
      [list[0]?.id, 3],
      [WATER_FREE, 3],
    ]);
  });

  it("during the 2x1, adds one free water per vial RECEIVED — 1 bought + 1 free = 2", async () => {
    const list = variants({ name: null });
    renderPanel(
      list,
      {
        addOns: [
          { id: WATER_ID, slug: "agua-bacteriostatica", sortOrder: 0, defaultVariantId: WATER_FREE },
        ],
      },
      [water()],
      { kind: "BUY_ONE_GET_ONE", startsAt: "2026-11-17T15:04:00.000Z", endsAt: "2026-12-17T22:59:59.000Z" },
    );

    await addToCart();

    expect(addMock.mock.calls).toEqual([
      [list[0]?.id, 1],
      [WATER_FREE, 2],
    ]);
    expect(screen.getByTestId("promo-product-notice")).toBeInTheDocument();
  });

  it("does NOT tick a default whose variant is sold out", () => {
    // The API returns the operator's stored choice without checking stock.
    // Pre-ticking a sold-out freebie would promise what the button then refuses.
    renderPanel(
      variants({ name: null }),
      {
        addOns: [
          { id: WATER_ID, slug: "agua-bacteriostatica", sortOrder: 0, defaultVariantId: WATER_FREE },
        ],
      },
      [water(0)],
    );

    expect(screen.getByRole("checkbox", { name: /Agua bacteriostática/ })).not.toBeChecked();
  });
});

describe("ProductPurchasePanel — option thumbnails", () => {
  const TEN_WITH_IMAGE = {
    ...TEN_MG,
    image: buildMedia({ id: fixtureId(7), url: "https://media.test/vial-10.jpg", alt: { es: "Vial de 10 mg" } }),
  } as const;
  const TWENTY_WITH_IMAGE = {
    ...TWENTY_MG,
    image: buildMedia({ id: fixtureId(8), url: "https://media.test/vial-20.jpg", alt: { es: "Vial de 20 mg" } }),
  } as const;

  it("shows each variant's OWN image inside its option", () => {
    // This is where the variant photographs live now. The hero shows the
    // product's own image and no longer swaps, so without this the pictures an
    // operator uploaded per size would appear nowhere on the page.
    renderPanel(variants(TEN_WITH_IMAGE, TWENTY_WITH_IMAGE));

    const ten = screen.getByRole("button", { name: /10 mg/ }).querySelector("img");
    const twenty = screen.getByRole("button", { name: /20 mg/ }).querySelector("img");

    expect(ten?.getAttribute("src")).toContain("vial-10");
    expect(twenty?.getAttribute("src")).toContain("vial-20");
  });

  it("keeps the thumbnail DECORATIVE, so the option is still named by its size", () => {
    // `alt=""` on purpose: the size beside it already names the option, and real
    // alt text here would make a screen reader read every option twice — and
    // would break every `getByRole("button", { name: /10 mg/ })` in this file,
    // for a reason that would not be obvious to whoever hit it.
    renderPanel(variants(TEN_WITH_IMAGE, TWENTY_WITH_IMAGE));

    const img = screen.getByRole("button", { name: /10 mg/ }).querySelector("img");

    expect(img).not.toBeNull();
    expect(img?.getAttribute("alt")).toBe("");
  });

  it("falls back to the PRODUCT's image for a variant that has none", () => {
    // A half-photographed catalogue is the normal case, and an option with no
    // picture beside options that have one reads as a missing image rather than
    // as a deliberate blank. `variantMedia` owns this rule; this asserts the
    // panel actually uses it, and that what it falls back to is the product's
    // own image rather than some other variant's.
    renderPanel(variants(TEN_MG, TWENTY_WITH_IMAGE), {
      media: [
        buildMedia({ id: fixtureId(9), url: "https://media.test/gallery.jpg", alt: { es: "Bote" } }),
      ],
    });

    const ten = screen.getByRole("button", { name: /10 mg/ }).querySelector("img");

    expect(ten?.getAttribute("src")).toContain("gallery");
    expect(ten?.getAttribute("src")).not.toContain("vial-20");
  });
});

describe("ProductPurchasePanel — sticky add-to-cart on mobile (client request, 2026-11-03)", () => {
  /** A controllable IntersectionObserver: the test decides when the main button leaves view. */
  let report: ((visible: boolean) => void) | null = null;
  class FakeObserver {
    constructor(private readonly callback: IntersectionObserverCallback) {
      report = (visible) =>
        this.callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    observe(): void {}
    disconnect(): void {}
    unobserve(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  beforeEach(() => {
    report = null;
    vi.stubGlobal("IntersectionObserver", FakeObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.classList.remove("has-sticky-buy");
    // jsdom has no scrollIntoView; one test installs a stub, so take it away again.
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("stays hidden while the main button is on screen, and appears once it scrolls away", () => {
    renderPanel(variants({ name: null }));
    expect(screen.queryByTestId("sticky-add-to-cart")).not.toBeInTheDocument();

    act(() => report?.(false));
    expect(screen.getByTestId("sticky-add-to-cart")).toBeInTheDocument();
    expect(document.body).toHaveClass("has-sticky-buy");

    act(() => report?.(true));
    expect(screen.queryByTestId("sticky-add-to-cart")).not.toBeInTheDocument();
  });

  it("adds exactly what the main button would — same variant, same quantity", async () => {
    const list = variants({ name: null });
    renderPanel(list);
    act(() => report?.(false));

    await userEvent.click(within(screen.getByTestId("sticky-add-to-cart")).getByRole("button", { name: "Añadir al carrito" }));

    expect(addMock.mock.calls).toEqual([[list[0]?.id, 1]]);
  });

  it("names the chosen size and shows the price for the chosen quantity", async () => {
    renderPanel(variants(TEN_MG, TWENTY_MG));
    await userEvent.click(screen.getByRole("button", { name: /20 mg/ }));
    act(() => report?.(false));

    const bar = screen.getByTestId("sticky-add-to-cart");
    expect(bar).toHaveTextContent("20 mg");
    expect(bar).toHaveTextContent(/€/);
  });

  it("sends the shopper to the size picker until a size is chosen, instead of a dead button", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    renderPanel(variants(TEN_MG, TWENTY_MG));
    act(() => report?.(false));

    const bar = within(screen.getByTestId("sticky-add-to-cart"));
    // No size named yet: the preview variant is not a choice.
    expect(screen.getByTestId("sticky-add-to-cart")).not.toHaveTextContent("10 mg");
    await userEvent.click(bar.getByRole("button", { name: "Elegir concentración" }));

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(addMock).not.toHaveBeenCalled();
  });

  it("has its own quantity stepper, sharing ONE quantity with the main one (client request, 2026-11-04)", async () => {
    const list = variants({ name: null });
    renderPanel(list);
    act(() => report?.(false));

    const bar = within(screen.getByTestId("sticky-add-to-cart"));
    expect(bar.getByRole("button", { name: "Quitar una unidad" })).toBeDisabled();
    await userEvent.click(bar.getByRole("button", { name: "Añadir una unidad" }));
    await userEvent.click(bar.getByRole("button", { name: "Añadir una unidad" }));

    expect(bar.getByTestId("sticky-quantity")).toHaveTextContent("3");
    // The main stepper moved with it: one quantity, two controls.
    expect(screen.getAllByRole("spinbutton", { name: "Cantidad" })[0]).toHaveValue(3);

    await userEvent.click(bar.getByRole("button", { name: "Añadir al carrito" }));
    expect(addMock.mock.calls).toEqual([[list[0]?.id, 3]]);
  });

  it("does nothing without IntersectionObserver — the page simply has no sticky bar", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    renderPanel(variants({ name: null }));
    expect(screen.queryByTestId("sticky-add-to-cart")).not.toBeInTheDocument();
  });
});
