import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";

// next-intl navigation needs a Next router at runtime; stub it for jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
  usePathname: () => "/checkout/processing",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/lib/api/order-status", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/api/order-status")>(
      "@/lib/api/order-status",
    );

  return { ...actual, fetchOrderPaymentStatus: vi.fn() };
});

/**
 * The screen now reaches for `reset()` — the cart token must be dropped once
 * payment is confirmed, or a returning shopper's header badge keeps counting
 * items they have already bought. Mocking the provider rather than wrapping one
 * keeps the assertion direct: `reset` is called exactly when `isPaid`.
 */
const resetCart = vi.hoisted(() => vi.fn());
vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({
    cart: null,
    itemCount: 0,
    add: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    refresh: vi.fn(),
    reset: resetCart,
  }),
}));

import { CheckoutProcessing } from "@/components/checkout-processing";
import {
  OrderNotFoundError,
  fetchOrderPaymentStatus,
  type OrderPaymentStatus,
} from "@/lib/api/order-status";

const ORDER = "NX-2026-000123";

function status(overrides: Partial<OrderPaymentStatus> = {}): OrderPaymentStatus {
  return {
    orderNumber: ORDER,
    status: "AWAITING_PAYMENT",
    isPaid: false,
    isTerminal: false,
    ...overrides,
  };
}

function renderScreen(locale: "es" | "en" = "es") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "es" ? esMessages : enMessages}
    >
      <CheckoutProcessing orderNumber={ORDER} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(fetchOrderPaymentStatus).mockReset();
  resetCart.mockReset();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CheckoutProcessing", () => {
  it("shows a waiting state and NEVER claims success before the API does", async () => {
    // The defining property of this screen. The return URL is forgeable; only
    // the API's answer — driven by a verified webhook — may say "paid".
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(status());

    renderScreen();

    expect(await screen.findByText("Estamos confirmando tu pago")).toBeInTheDocument();
    expect(screen.queryByText("Pago confirmado")).not.toBeInTheDocument();
  });

  it("renders the order reference so a support ticket can quote it", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(status());

    renderScreen();

    expect(await screen.findByText(ORDER)).toBeInTheDocument();
  });

  it("announces the outcome in a live region", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(status());

    renderScreen();

    const live = await screen.findByRole("status");
    expect(live).toHaveAttribute("aria-live", "polite");
  });

  it("reports PAID once the API says the payment settled", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      // PAID is deliberately NOT terminal in the API's sense — it moves on to
      // FULFILLING. Stopping on `isPaid` is what keeps a paid customer from
      // watching a spinner until the timeout.
      status({ status: "PAID", isPaid: true, isTerminal: false }),
    );

    renderScreen();

    expect(await screen.findByText("Pago confirmado")).toBeInTheDocument();
  });

  it("stops polling once the order has settled", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      status({ status: "PAID", isPaid: true }),
    );

    renderScreen();

    await screen.findByText("Pago confirmado");
    // A settled order cannot change back; continuing to poll would be a
    // self-inflicted load test on the public endpoint.
    expect(fetchOrderPaymentStatus).toHaveBeenCalledTimes(1);
  });

  it("forgets the guest cart token ONCE payment is confirmed", async () => {
    // Checkout converted that cart into an order server-side, so the token in
    // the cookie now names something nothing can be added to. Leaving it there
    // is why the header badge would keep counting an order the customer has
    // already paid for.
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      status({ status: "PAID", isPaid: true }),
    );

    renderScreen();

    await screen.findByText("Pago confirmado");
    await waitFor(() => expect(resetCart).toHaveBeenCalledTimes(1));
  });

  it("KEEPS the cart when the payment did not settle", async () => {
    // A customer who abandons the hosted payment page and comes back must still
    // have their basket, which is why this lives on the confirmed-paid signal
    // and not on the redirect.
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      status({ status: "FAILED", isPaid: false, isTerminal: true }),
    );

    renderScreen();

    await screen.findByText("El pago no se ha completado");
    expect(resetCart).not.toHaveBeenCalled();
  });

  it("gives PAYMENT_MISMATCH its own alarming copy, distinct from a plain failure", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      status({ status: "PAYMENT_MISMATCH", isPaid: false, isTerminal: true }),
    );

    renderScreen();

    // A mismatch means money may well have moved while our ledger refused the
    // settlement — telling the customer "payment failed, you were not charged"
    // would be a lie, and the copy must not be shared with the FAILED branch.
    expect(
      await screen.findByText("Tu pago necesita revisión manual"),
    ).toBeInTheDocument();
    expect(screen.queryByText("El pago no se ha completado")).not.toBeInTheDocument();
  });

  it("reports a plain failure for a terminal, unpaid, non-mismatch order", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      status({ status: "FAILED", isPaid: false, isTerminal: true }),
    );

    renderScreen();

    expect(await screen.findByText("El pago no se ha completado")).toBeInTheDocument();
    expect(
      screen.queryByText("Tu pago necesita revisión manual"),
    ).not.toBeInTheDocument();
  });

  it("reports an unknown order number instead of retrying forever", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockRejectedValue(
      new OrderNotFoundError(ORDER),
    );

    renderScreen();

    expect(await screen.findByText("No encontramos ese pedido")).toBeInTheDocument();
    expect(fetchOrderPaymentStatus).toHaveBeenCalledTimes(1);
  });

  it("KEEPS POLLING through a transient API failure", async () => {
    // A single 503 must not be reported as "not paid". This is the difference
    // between a blip and a verdict.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(fetchOrderPaymentStatus)
      .mockRejectedValueOnce(new Error("Order status request failed (503)"))
      .mockResolvedValue(status({ status: "PAID", isPaid: true }));

    renderScreen();

    await waitFor(() => {
      expect(fetchOrderPaymentStatus).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });

    expect(screen.getByText("Pago confirmado")).toBeInTheDocument();
  });

  it("offers a support route on every non-paid outcome", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      status({ status: "PAYMENT_MISMATCH", isPaid: false, isTerminal: true }),
    );

    renderScreen();

    expect(
      await screen.findByRole("link", { name: "Contactar con soporte" }),
    ).toHaveAttribute("href", "/contact");
  });

  it("drops the support route once the order is paid", async () => {
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(
      status({ status: "PAID", isPaid: true }),
    );

    renderScreen();

    await screen.findByText("Pago confirmado");
    expect(
      screen.queryByRole("link", { name: "Contactar con soporte" }),
    ).not.toBeInTheDocument();
  });

  it("renders English copy for the /en route", async () => {
    // The reason the API's return URL now carries a locale segment at all.
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(status());

    renderScreen("en");

    expect(await screen.findByText("Confirming your payment")).toBeInTheDocument();
  });

  it("stops polling when unmounted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(status());

    const { unmount } = renderScreen();

    await waitFor(() => {
      expect(fetchOrderPaymentStatus).toHaveBeenCalledTimes(1);
    });

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(fetchOrderPaymentStatus).toHaveBeenCalledTimes(1);
  });

  describe("the chosen pickup point", () => {
    function remember(orderNumber: string): void {
      window.sessionStorage.setItem(
        "nexum.checkout.servicePoint",
        JSON.stringify({
          orderNumber,
          name: "PAPELERIA PILI",
          address: "CALLE DE LA BATALLA DE LEPANTO, 50002 ZARAGOZA",
        }),
      );
    }

    it("shows the point the checkout form handed over for THIS order", async () => {
      vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(status({ status: "PAID", isPaid: true }));
      remember(ORDER);

      renderScreen();

      const block = await screen.findByTestId("checkout-service-point");
      expect(block).toHaveTextContent("Punto de recogida");
      expect(block).toHaveTextContent("PAPELERIA PILI");
      expect(block).toHaveTextContent("CALLE DE LA BATALLA DE LEPANTO, 50002 ZARAGOZA");
    });

    it("shows nothing for a home-delivery order, or another order's point", async () => {
      vi.mocked(fetchOrderPaymentStatus).mockResolvedValue(status({ status: "PAID", isPaid: true }));
      remember("NX-2026-999999");

      renderScreen();

      expect(await screen.findByText("Pago confirmado")).toBeInTheDocument();
      expect(screen.queryByTestId("checkout-service-point")).not.toBeInTheDocument();
    });
  });
});
