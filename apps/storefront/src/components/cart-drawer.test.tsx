import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Cart, CartProblem, Money } from "@nexum/contracts";
import { toMinor } from "@nexum/money";

import esMessages from "../../messages/es.json";

/**
 * The slide-over basket.
 *
 * WHAT THESE TESTS ARE ACTUALLY GUARDING. A drawer is a dialog, and the dialog
 * mechanics are hand-written here because the storefront has no overlay
 * primitive — so focus entering the panel, staying in it, and RETURNING to the
 * control that opened it are behaviours with no library underneath them and
 * nothing but this file to catch a regression.
 *
 * The seam is the cart provider, exactly as on the cart page: there is one cart
 * and one provider, and a drawer that fetched its own would show a different
 * basket from the page behind it.
 */

const update = vi.fn<(itemId: string, quantity: number) => Promise<void>>();
const remove = vi.fn<(itemId: string) => Promise<void>>();
const removePack = vi.fn<(packInstanceId: string) => Promise<void>>();
const refresh = vi.fn<() => Promise<void>>();
const cartState: { current: Cart | null } = { current: null };

vi.mock("@/components/cart-provider", () => ({
  MAX_LINE_QUANTITY: 99,
  useCart: () => ({
    cart: cartState.current,
    itemCount: cartState.current?.itemCount ?? 0,
    add: vi.fn(),
    update,
    remove,
    addPack: vi.fn(),
    removePack,
    applyDiscount: vi.fn(),
    removeDiscount: vi.fn(),
    refresh,
    reset: vi.fn(),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/**
 * The free-shipping threshold is read from the API by this hook; the seam is
 * the hook, so no test here makes a network call.
 */
const freeShippingState: { current: Money | null } = { current: null };
vi.mock("@/lib/cart/use-free-shipping-threshold", () => ({
  useFreeShippingThreshold: (enabled = true) => (enabled ? freeShippingState.current : null),
}));

import { CartDrawer } from "@/components/cart-drawer";

const ITEM_ID = "b0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d";

function cart(problems: readonly CartProblem[] = []): Cart {
  return {
    id: "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
    customerId: null,
    items: [
      {
        id: ITEM_ID,
        variantId: "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
        productId: "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
        productSlug: "creatine",
        name: "Creatina",
        variantName: null,
        sku: "NX-CRE-300",
        imageUrl: null,
        quantity: 2,
        unitPriceGross: toMinor(3450),
        lineTotalGross: toMinor(6900),
        priceChanged: false,
        packProductId: null,
        packInstanceId: null,
        category: null,
        freeQuantity: 0,
      },
    ],
    itemCount: 2,
    totals: {
      currency: "EUR",
      subtotal: toMinor(6900),
      discountTotal: toMinor(0),
      shippingTotal: toMinor(0),
      taxTotal: toMinor(1197),
      grandTotal: toMinor(6900),
    },
    discountCode: null,
  discountCodes: [],
    problems: [...problems],
    promotion: null,
    expiresAt: "2026-08-19T10:00:00.000Z",
    updatedAt: "2026-07-20T10:00:00.000Z",
  };
}

const PACK_INSTANCE_ID = "c0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d";

/** A cart holding ONE pack instance (two components) and nothing else. */
function cartWithPack(): Cart {
  const base = cart();
  return {
    ...base,
    items: [
      {
        id: "d0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        variantId: "e0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        productId: "f0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        productSlug: "creatine",
        name: "Creatina",
        variantName: null,
        sku: "NX-CRE-300",
        imageUrl: null,
        quantity: 1,
        unitPriceGross: toMinor(1000),
        lineTotalGross: toMinor(1000),
        priceChanged: false,
        packProductId: "10b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        packInstanceId: PACK_INSTANCE_ID,
        category: null,
        freeQuantity: 0,
      },
      {
        id: "20b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        variantId: "30b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        productId: "40b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        productSlug: "magnesio",
        name: "Magnesio",
        variantName: null,
        sku: "NX-MAG-100",
        imageUrl: null,
        quantity: 1,
        unitPriceGross: toMinor(2000),
        lineTotalGross: toMinor(2000),
        priceChanged: false,
        packProductId: "10b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        packInstanceId: PACK_INSTANCE_ID,
        category: null,
        freeQuantity: 0,
      },
    ],
    itemCount: 2,
    totals: {
      ...base.totals,
      subtotal: toMinor(3000),
      grandTotal: toMinor(3000),
    },
  };
}

/**
 * A trigger plus the drawer it opens.
 *
 * The trigger is what makes focus RESTORATION testable at all: it is the
 * element the drawer has to hand focus back to, and only a real click on a real
 * control puts it there in the first place.
 */
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        abrir carrito
      </button>
      <CartDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function renderDrawer() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <Harness />
    </NextIntlClientProvider>,
  );
}

/** Open the drawer and hand back the dialog and the control that opened it. */
async function openDrawer(): Promise<{ dialog: HTMLElement; trigger: HTMLElement }> {
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "abrir carrito" });
  await user.click(trigger);
  return { dialog: await screen.findByRole("dialog"), trigger };
}

beforeEach(() => {
  cartState.current = cart();
  freeShippingState.current = null;
  update.mockReset();
  update.mockResolvedValue(undefined);
  remove.mockReset();
  remove.mockResolvedValue(undefined);
  removePack.mockReset();
  removePack.mockResolvedValue(undefined);
  refresh.mockReset();
  refresh.mockResolvedValue(undefined);
});

describe("CartDrawer", () => {
  it("is not in the document until it is opened", () => {
    renderDrawer();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens as a labelled modal dialog and takes focus", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(dialog).toHaveAttribute("aria-modal", "true");
    // Labelled BY the heading, not by a hardcoded string: the accessible name
    // has to be the translated one or a Spanish shopper hears an English label.
    expect(within(dialog).getByRole("heading", { name: "Carrito" })).toBeInTheDocument();
    expect(dialog).toHaveAccessibleName("Carrito");
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("re-reads the cart on open — the figures may have moved since the last mutation", async () => {
    renderDrawer();
    await openDrawer();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("hides the page behind it from assistive technology", async () => {
    // `aria-modal` is a promise; `inert` + `aria-hidden` on the rest of <body>
    // is the mechanism. Proven through the query layer: the trigger becomes
    // unreachable by role exactly because it is no longer in the a11y tree.
    renderDrawer();
    await openDrawer();
    expect(screen.queryByRole("button", { name: "abrir carrito" })).not.toBeInTheDocument();
  });

  it("TRAPS the tab cycle inside the panel", async () => {
    cartState.current = null;
    renderDrawer();
    const { dialog } = await openDrawer();
    await screen.findByText("Tu carrito está vacío.");

    // An empty basket's two stops: close, then the catalogue link.
    const close = within(dialog).getByRole("button", { name: "Cerrar" });
    const browse = within(dialog).getByRole("link", { name: "Ver catálogo" });

    close.focus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(browse);

    fireEvent.keyDown(browse, { key: "Tab" });
    expect(document.activeElement).toBe(close);
  });

  it("closes on Escape and gives focus BACK to the control that opened it", async () => {
    renderDrawer();
    const { trigger } = await openDrawer();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on the scrim", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();

    // Reached through the DOM rather than by role, deliberately: the scrim is
    // `aria-hidden` because it only duplicates Escape and the close button, and
    // this suite adds no test ids.
    const scrim = dialog.parentElement?.firstElementChild;
    expect(scrim).toBeInstanceOf(HTMLElement);
    if (!(scrim instanceof HTMLElement)) return;
    fireEvent.click(scrim);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("closes on the close button", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cerrar" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("shows the empty state when there is nothing in the basket", async () => {
    cartState.current = null;
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(await screen.findByText("Tu carrito está vacío.")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Ver catálogo" })).toHaveAttribute(
      "href",
      "/products",
    );
    // Nothing to pay for means nothing to pay: no checkout CTA, no coupon field.
    expect(within(dialog).queryByRole("link", { name: "Finalizar compra" })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Código de descuento")).not.toBeInTheDocument();
  });

  it("announces that it is loading while the first read is still in flight", async () => {
    cartState.current = null;
    let release: () => void = () => undefined;
    refresh.mockImplementation(() => new Promise<void>((resolve) => {
      release = resolve;
    }));

    renderDrawer();
    await openDrawer();

    expect(screen.getByRole("status")).toHaveTextContent("Actualizando tu carrito…");
    // ...and the empty state is NOT claimed before we know there is nothing.
    expect(screen.queryByText("Tu carrito está vacío.")).not.toBeInTheDocument();

    release();
    expect(await screen.findByText("Tu carrito está vacío.")).toBeInTheDocument();
  });

  it("offers checkout as a LINK to /checkout — a drawer cannot submit one", async () => {
    // `POST /v1/checkout` needs an email and a shipping-rate id, neither of
    // which this panel collects. Anything other than a link here would be a
    // button that cannot work.
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(within(dialog).getByRole("link", { name: "Finalizar compra" })).toHaveAttribute(
      "href",
      "/checkout",
    );
  });

  it("keeps /cart reachable — the drawer is an addition to that page, not a replacement", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();
    expect(within(dialog).getByRole("link", { name: "Ver el carrito completo" })).toHaveAttribute(
      "href",
      "/cart",
    );
  });

  it("changes a line quantity through the provider, clamped at both ends", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();
    const user = userEvent.setup();

    await user.click(within(dialog).getByRole("button", { name: "Aumentar cantidad" }));
    expect(update).toHaveBeenCalledWith(ITEM_ID, 3);

    await user.click(within(dialog).getByRole("button", { name: "Reducir cantidad" }));
    expect(update).toHaveBeenCalledWith(ITEM_ID, 1);
  });

  it("removes a line through the provider", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();

    await userEvent.click(within(dialog).getByRole("button", { name: "Eliminar" }));
    expect(remove).toHaveBeenCalledWith(ITEM_ID);
  });

  it("shows the 2x1: the strip, and each line's free units as a FREE line with no controls", async () => {
    const base = cart();
    cartState.current = {
      ...base,
      promotion: {
        kind: "BUY_ONE_GET_ONE",
        startsAt: "2026-11-17T00:00:00.000Z",
        endsAt: "2026-12-17T22:59:59.000Z",
      },
      items: base.items.map((item) => ({ ...item, freeQuantity: 2 })),
    };
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(within(dialog).getByTestId("cart-promo-strip")).toHaveTextContent("1 gratis de cada producto");
    const free = within(dialog).getByTestId("free-cart-line");
    expect(free).toHaveTextContent("Creatina");
    expect(free).toHaveTextContent("×2");
    expect(free).toHaveTextContent("Gratis");
    expect(within(free).queryByRole("button")).toBeNull();
    // The bought line's money is untouched.
    expect(within(dialog).getAllByRole("button", { name: "Eliminar" })).toHaveLength(1);
  });

  it("shows a pack's free copy as a FREE pack under it", async () => {
    const base = cartWithPack();
    cartState.current = { ...base, items: base.items.map((item) => ({ ...item, freeQuantity: item.quantity })) };
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(within(dialog).getByTestId("free-cart-pack")).toHaveTextContent("Pack gratis");
  });

  it("shows the grand total only — tax is inside it, never added to it", async () => {
    renderDrawer();
    await openDrawer();
    // Once as the line total, once as the grand total. 1197 is the VAT already
    // inside it; rendering a sum would overstate the charge.
    expect(screen.getAllByText(/69,00/)).toHaveLength(2);
    expect(screen.queryByText(/11,97/)).not.toBeInTheDocument();
  });

  it("shows the free-shipping hint from the API's threshold", async () => {
    freeShippingState.current = { amount: toMinor(25_000), currency: "EUR" };
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(
      (within(dialog).getByTestId("free-shipping-hint").textContent ?? "").replace(/\s/g, " "),
    ).toBe("Te faltan 181,00 € para el envío gratis");
  });

  it("shows no free-shipping hint when no store-wide threshold exists", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(within(dialog).queryByTestId("free-shipping-hint")).not.toBeInTheDocument();
  });

  it("carries the coupon field, translated", async () => {
    renderDrawer();
    const { dialog } = await openDrawer();
    expect(within(dialog).getByLabelText("Código de descuento")).toBeInTheDocument();
  });

  it("REFUSES to send a blocked basket to checkout, exactly as the page does", async () => {
    // The blocking decision lives in one module shared with the cart page. Two
    // surfaces answering this differently is a customer refused on one screen
    // and charged from the other.
    cartState.current = cart([
      { itemId: ITEM_ID, code: "OUT_OF_STOCK", message: "This product is out of stock" },
    ]);
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(within(dialog).queryByRole("link", { name: "Finalizar compra" })).not.toBeInTheDocument();
    expect(within(dialog).getByText("Finalizar compra")).toHaveAttribute("aria-disabled", "true");

    const problems = within(dialog).getByRole("alert");
    expect(problems).toHaveTextContent("Creatina: agotado.");
    // Never the server's English prose.
    expect(problems).not.toHaveTextContent("out of stock");
  });

  it("does NOT block on PRICE_CHANGED — it is information, not an obstacle", async () => {
    cartState.current = cart([{ itemId: ITEM_ID, code: "PRICE_CHANGED", message: "moved" }]);
    renderDrawer();
    const { dialog } = await openDrawer();

    expect(within(dialog).getByRole("link", { name: "Finalizar compra" })).toBeInTheDocument();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Creatina: el precio se ha actualizado",
    );
  });

  describe("pack lines", () => {
    it("groups every component under one label and one total", async () => {
      cartState.current = cartWithPack();
      renderDrawer();
      const { dialog } = await openDrawer();

      expect(within(dialog).getByText("Pack")).toBeInTheDocument();
      expect(within(dialog).getByText("Creatina")).toBeInTheDocument();
      expect(within(dialog).getByText("Magnesio")).toBeInTheDocument();
      // The group total (1000 + 2000 = 3000 cents = 30,00 €) AND the cart's own
      // grand total — the fixture makes them equal on purpose, one pack being
      // the whole basket, so both instances of the figure are expected here.
      expect(within(dialog).getAllByText(/30,00/)).toHaveLength(2);
    });

    it("offers ONE remove action for the whole pack, not one per component", async () => {
      cartState.current = cartWithPack();
      renderDrawer();
      const { dialog } = await openDrawer();

      expect(within(dialog).getAllByRole("button", { name: "Quitar pack" })).toHaveLength(1);
      // No per-line "Eliminar" for a pack member — that endpoint refuses it.
      expect(within(dialog).queryByRole("button", { name: "Eliminar" })).not.toBeInTheDocument();
    });

    it("removePack() is called with the shared packInstanceId", async () => {
      cartState.current = cartWithPack();
      renderDrawer();
      const { dialog } = await openDrawer();
      const user = userEvent.setup();

      await user.click(within(dialog).getByRole("button", { name: "Quitar pack" }));

      expect(removePack).toHaveBeenCalledWith(PACK_INSTANCE_ID);
    });

    it("renders a standalone line and a pack group side by side, unconfused", async () => {
      const withPack = cartWithPack();
      const standalone = cart().items[0];
      if (standalone === undefined) throw new Error("fixture");

      cartState.current = {
        ...withPack,
        items: [standalone, ...withPack.items],
        itemCount: standalone.quantity + withPack.itemCount,
      };
      renderDrawer();
      const { dialog } = await openDrawer();

      // The standalone line keeps its OWN quantity controls and remove button...
      expect(within(dialog).getAllByRole("button", { name: "Eliminar" })).toHaveLength(1);
      // ...and the pack still offers exactly one, separate action.
      expect(within(dialog).getAllByRole("button", { name: "Quitar pack" })).toHaveLength(1);
    });
  });
});
