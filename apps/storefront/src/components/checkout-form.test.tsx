import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Cart } from "@nexum/contracts";
import { toMinor } from "@nexum/money";
import { CheckoutForm } from "@/components/checkout-form";
import esMessages from "../../messages/es.json";

/**
 * Checkout — the last screen we own before the customer is on the payment
 * provider's domain.
 *
 * The assertions that matter are about what the form CANNOT do: it cannot state
 * an amount, it cannot invent a shipping method, and it cannot let a rate priced
 * for one country survive a change of destination.
 */

/**
 * Type-only, so it is erased before `vi.hoisted` runs — it exists purely to give
 * the mocks below the REAL signatures of the functions they stand in for.
 */
import type * as StorefrontApi from "@/lib/api";

/**
 * The mocks are typed on their ARGUMENTS and deliberately loose on their return.
 *
 * A bare `vi.fn()` is `Mock<(...args: any[]) => any>`, so `mock.calls[0]` is
 * `any[]` and the destructured `body` below — the value this file's most
 * important assertions are made against — was an unchecked `any`. Pinning the
 * parameters means a change to `startCheckout`'s input type breaks this test
 * instead of being asserted past.
 *
 * The RESOLVED value stays `unknown` on purpose: `quote()` builds fixtures
 * through a `Record<string, unknown>` override bag, so demanding the exact
 * `ShippingQuoteResponse` here would force the fixture helper to be rewritten to
 * satisfy a type this test never depends on.
 */
const { fetchShippingQuote, fetchServicePoints, startCheckout, newIdempotencyKey } = vi.hoisted(() => ({
  fetchShippingQuote:
    vi.fn<(...args: Parameters<typeof StorefrontApi.fetchShippingQuote>) => Promise<unknown>>(),
  fetchServicePoints:
    vi.fn<(...args: Parameters<typeof StorefrontApi.fetchServicePoints>) => Promise<unknown>>(),
  startCheckout:
    vi.fn<(...args: Parameters<typeof StorefrontApi.startCheckout>) => Promise<unknown>>(),
  newIdempotencyKey: vi.fn<typeof StorefrontApi.newIdempotencyKey>(() => "idem-key-1"),
}));

vi.mock("@/lib/api", async () => {
  const http = await vi.importActual<typeof import("@/lib/api/http")>("@/lib/api/http");
  return {
    fetchShippingQuote,
    fetchServicePoints,
    startCheckout,
    newIdempotencyKey,
    isApiError: http.isApiError,
    ApiError: http.ApiError,
  };
});

import { ApiError } from "@/lib/api/http";
import { TERMS_VERSION } from "@/lib/legal";

const cartState: { current: Cart | null } = { current: null };
vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({
    cart: cartState.current,
    itemCount: cartState.current?.itemCount ?? 0,
    add: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    refresh: vi.fn(),
    reset: vi.fn(),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

const CART_ID = "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d";
const RATE_ID = "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f";

function cart(overrides: Partial<Cart> = {}): Cart {
  return {
    id: CART_ID,
    customerId: null,
    items: [
      {
        id: "b0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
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
    problems: [],
    promotion: null,
    expiresAt: "2026-08-19T10:00:00.000Z",
    updatedAt: "2026-07-20T10:00:00.000Z",
    ...overrides,
  };
}

function quote(overrides: Record<string, unknown> = {}) {
  return {
    countryCode: "ES",
    currency: "EUR",
    destinationServed: true,
    subtotalGross: toMinor(6900),
    weightGrams: 600,
    options: [
      {
        rateId: RATE_ID,
        // Per-locale. The form renders it through the same fallback chain every
        // other locale-keyed name uses, so an English-only quote would show its
        // English name rather than a blank row.
        name: { es: "Estándar (2-3 días)", en: "Standard (2-3 days)" },
        currency: "EUR",
        priceGross: toMinor(495),
        isFree: false,
      },
    ],
    ...overrides,
  };
}

function renderForm() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CheckoutForm />
    </NextIntlClientProvider>,
  );
}

/** Fill everything the API requires, then pick the quoted shipping method. */
async function fillAddress(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Email"), "ana@example.com");
  await user.type(screen.getByLabelText("Nombre"), "Ana");
  await user.type(screen.getByLabelText("Apellidos"), "García");
  await user.type(screen.getByLabelText("Dirección"), "Calle Mayor");
  await user.type(screen.getByLabelText("Número"), "1");
  await user.type(screen.getByLabelText("Ciudad"), "Madrid");
  await user.type(screen.getByLabelText("Código postal"), "28001");
  await user.selectOptions(screen.getByLabelText("País"), "ES");
  await user.type(screen.getByLabelText("Teléfono"), "+34 600 000 000");
}

/** Choose a pickup point from the picker's dropdown, by its visible name. */
async function pickPoint(user: ReturnType<typeof userEvent.setup>, name: RegExp): Promise<void> {
  const option = await screen.findByRole("option", { name });
  await user.selectOptions(screen.getByRole("combobox", { name: "Punto de recogida" }), option);
}

/**
 * jsdom implements `location.assign` as a "Not implemented" console error, so a
 * successful checkout would otherwise fill the run with noise and there would be
 * nothing to assert the redirect against. Replacing the whole `location` object
 * is the only way — its methods are non-configurable.
 */
const assign = vi.fn();
beforeEach(() => {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, assign },
  });
  assign.mockReset();
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  cartState.current = cart();
  fetchShippingQuote.mockReset().mockResolvedValue(quote());
  fetchServicePoints.mockReset();
  window.sessionStorage.clear();
  startCheckout.mockReset();
  newIdempotencyKey.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CheckoutForm", () => {
  it("refuses to render a form for an empty cart", () => {
    cartState.current = cart({ items: [], itemCount: 0 });
    renderForm();
    expect(screen.getByText("Tu carrito está vacío")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });

  it("shows no shipping options until a destination is chosen", () => {
    renderForm();
    expect(
      screen.getByText("Indica el país y el código postal para ver las opciones de envío."),
    ).toBeInTheDocument();
    expect(fetchShippingQuote).not.toHaveBeenCalled();
  });

  it("quotes shipping from the API — the price is never assembled here", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);

    await waitFor(() =>
      expect(fetchShippingQuote).toHaveBeenCalledWith(
        { countryCode: "ES", postalCode: "28001" },
        expect.anything(),
      ),
    );
    expect(await screen.findByText("Estándar (2-3 días)")).toBeInTheDocument();
    // …and NOT the English member of the same record. The regression this
    // guards is the one that mattered most: the delivery method was the last
    // thing a Spanish shopper read before being handed to the payment provider,
    // and it read "Standard (2-3 days)".
    expect(screen.queryByText("Standard (2-3 days)")).not.toBeInTheDocument();
  });

  it("falls back to another locale rather than leaving a method unlabelled", async () => {
    // A translation gap is an editor's problem, not a reason to render a blank
    // radio row the shopper cannot tell apart from the next one.
    fetchShippingQuote.mockResolvedValue(
      quote({
        options: [
          {
            rateId: RATE_ID,
            name: { en: "Standard (2-3 days)" },
            currency: "EUR",
            priceGross: toMinor(495),
            isFree: false,
          },
        ],
      }),
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);

    expect(await screen.findByText("Standard (2-3 days)")).toBeInTheDocument();
  });

  it("treats an unserved country as an ORDINARY answer, not an error", async () => {
    // The contract models this as a 200 with `destinationServed: false` for
    // exactly this reason: a shopper changing the dropdown is not a client fault.
    fetchShippingQuote.mockResolvedValue(quote({ destinationServed: false, options: [] }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);

    expect(
      await screen.findByText("Todavía no realizamos envíos a este país."),
    ).toBeInTheDocument();
  });

  describe("the summary shows what the API will charge", () => {
    /** Intl inserts a NARROW NO-BREAK SPACE before "€"; compare on plain spaces. */
    function textOf(testId: string): string {
      return (screen.getByTestId(testId).textContent ?? "").replace(/\s/g, " ");
    }

    it("shows shipping as still to be chosen, and the total without it, before a method is picked", async () => {
      renderForm();

      expect(textOf("summary-shipping")).toBe("Selecciona un método");
      expect(textOf("summary-total")).toBe("69,00 €");
    });

    it("shows the SELECTED option's price and adds it to the total", async () => {
      // The old summary rendered the cart's shippingTotal (always 0) and its
      // grandTotal, so the customer saw "Envío 0,00 €" and 69,00 € and was
      // then charged 73,95 € by the payment page.
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await fillAddress(user);
      await user.click(await screen.findByRole("radio"));

      expect(textOf("summary-shipping")).toBe("4,95 €");
      expect(textOf("summary-total")).toBe("73,95 €");
    });

    it("adds the selected shipping to the DISCOUNTED grand total", async () => {
      cartState.current = cart({
        discountCode: "SAVE10",
  discountCodes: ["SAVE10"],
        totals: {
          currency: "EUR",
          subtotal: toMinor(6900),
          discountTotal: toMinor(1000),
          shippingTotal: toMinor(0),
          taxTotal: toMinor(1024),
          grandTotal: toMinor(5900),
        },
      });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await fillAddress(user);
      await user.click(await screen.findByRole("radio"));

      expect(textOf("summary-total")).toBe("63,95 €");
    });

    it("shows a free-over-threshold option as free and leaves the total unchanged", async () => {
      fetchShippingQuote.mockResolvedValue(
        quote({
          options: [
            {
              rateId: RATE_ID,
              name: { es: "Estándar (2-3 días)", en: "Standard (2-3 days)" },
              currency: "EUR",
              priceGross: toMinor(0),
              isFree: true,
            },
          ],
        }),
      );
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await fillAddress(user);
      await user.click(await screen.findByRole("radio"));

      expect(textOf("summary-shipping")).toBe("Gratis");
      expect(textOf("summary-total")).toBe("69,00 €");
    });
  });

  it("asks only for name, email, address and phone — no company, line 2, region or VAT number", () => {
    renderForm();
    for (const id of ["company", "line2", "region", "vatNumber"]) {
      expect(document.getElementById(id)).toBeNull();
    }
    for (const label of ["Email", "Nombre", "Apellidos", "Dirección", "Número", "Ciudad", "Código postal", "País", "Teléfono"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it("arrives with the terms pre-ticked, and blocks submission once they are unticked", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);
    await user.click(await screen.findByRole("radio"));
    expect(screen.getByRole("checkbox")).toBeChecked();
    await user.click(screen.getByRole("checkbox"));

    await user.click(screen.getByRole("button", { name: "Ir al pago" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Debes aceptar los términos y condiciones para continuar.",
    );
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("blocks submission until a shipping method is selected", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);
    await screen.findByText("Estándar (2-3 días)");

    await user.click(screen.getByRole("button", { name: "Ir al pago" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Selecciona un método de envío.");
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("submits EXPLICIT nulls for the optional address fields", async () => {
    // `addressFieldsSchema` declares them `.nullable()`, not `.nullish()`, so an
    // omitted key is a validation failure and `""` is a meaningless value.
    startCheckout.mockResolvedValue({
      orderNumber: "NX-2026-000123",
      checkoutUrl: "https://pay.test/session/1",
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);
    await user.click(await screen.findByRole("radio"));
    await user.click(screen.getByRole("button", { name: "Ir al pago" }));

    await waitFor(() => expect(startCheckout).toHaveBeenCalled());
    const [body, options] = startCheckout.mock.calls[0] ?? [];
    expect(body).toMatchObject({
      cartId: CART_ID,
      email: "ana@example.com",
      shippingMethodId: RATE_ID,
      billingAddress: null,
      vatNumber: null,
      locale: "es",
      acceptedTermsVersion: TERMS_VERSION,
      shippingAddress: {
        company: null,
        line2: null,
        region: null,
        line1: "Calle Mayor",
        houseNumber: "1",
        phone: "+34 600 000 000",
        countryCode: "ES",
      },
    });
    // No amount, anywhere. The grand total is recomputed server-side.
    expect(JSON.stringify(body)).not.toContain("6900");
    expect(options).toMatchObject({ idempotencyKey: "idem-key-1" });

    // A full navigation, not a router push: the destination is the payment
    // provider's own domain, which Next's client router cannot route to.
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pay.test/session/1"));
  });

  it("measures checkout: begin_checkout on arrival, add_shipping_info on pay — never a purchase", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.dataLayer = [];
    try {
      startCheckout.mockResolvedValue({ orderNumber: "NX-2026-000123", checkoutUrl: "https://pay.test/session/1" });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await fillAddress(user);
      await user.click(await screen.findByRole("radio"));
      await user.click(screen.getByRole("button", { name: "Ir al pago" }));
      await waitFor(() => expect(assign).toHaveBeenCalled());

      const events = (window.dataLayer ?? []).flatMap((entry) =>
        typeof entry === "object" && entry !== null && "event" in entry ? [entry as Record<string, unknown>] : [],
      );
      expect(events.map((entry) => entry["event"])).toEqual(["begin_checkout", "add_shipping_info"]);
      expect(events[1]).toMatchObject({
        ecommerce: { shipping_tier: "Estándar (2-3 días)", content_ids: ["NX-CRE-300"] },
      });

      // The confirmation page reports the purchase from this, once the API says PAID.
      const pending: unknown = JSON.parse(window.sessionStorage.getItem("nexum_pending_purchase_v2") ?? "null");
      expect(pending).toMatchObject({
        orderNumber: "NX-2026-000123",
        shipping: 495,
        currency: "EUR",
        items: [expect.objectContaining({ id: "NX-CRE-300" })],
      });
    } finally {
      delete process.env.NEXT_PUBLIC_GTM_ID;
      delete window.dataLayer;
    }
  });

  it("generates the idempotency key ONCE, not per render", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);
    await screen.findByText("Estándar (2-3 días)");

    // The whole point is that a double-clicked button and a proxy retry send the
    // SAME key; a key regenerated on re-render defeats that exactly.
    expect(newIdempotencyKey).toHaveBeenCalledTimes(1);
  });

  it("translates an API failure code instead of showing the API's English", async () => {
    startCheckout.mockRejectedValue(
      new ApiError(409, {
        code: "OUT_OF_STOCK",
        message: "This product is out of stock",
        requestId: "req-1",
      }),
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderForm();
    await fillAddress(user);
    await user.click(await screen.findByRole("radio"));
    await user.click(screen.getByRole("button", { name: "Ir al pago" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Algún artículo se ha agotado");
    expect(alert).not.toHaveTextContent("out of stock");
  });

  /**
   * REGRESSION. The discount row is one click from payment authorisation and had
   * NO coverage: an audit inverted its sign and relabelled it, and all 10 tests
   * still passed, because every fixture set `discountTotal: 0` / `discountCode: null`
   * so the row never rendered.
   */
  describe("discount row", () => {
    it("names the code carrying into checkout beside the deduction", () => {
      cartState.current = cart({
        totals: {
          currency: "EUR",
          subtotal: toMinor(6900),
          discountTotal: toMinor(500),
          shippingTotal: toMinor(0),
          taxTotal: toMinor(1197),
          grandTotal: toMinor(6400),
        },
        discountCode: "SUMMER10",
  discountCodes: ["SUMMER10"],
      });
      renderForm();

      const row = screen.getByText("Descuento (SUMMER10)").closest("div");
      expect(row).not.toBeNull();
      expect(row).toHaveTextContent("−5,00");
      // The sign matters: a discount is a deduction, never an addition.
      expect(row).not.toHaveTextContent("+5,00");
    });

    it("still shows an accepted ZERO-deduction code instead of hiding it", () => {
      // FREE_SHIPPING contributes exactly 0 to the subtotal, so guarding this row
      // on `discountTotal > 0` made an accepted code visible in the cart and then
      // vanish here — two surfaces disagreeing about one cart.
      cartState.current = cart({ discountCode: "SHIPFREE" });
      renderForm();

      expect(screen.getByText("Descuento (SHIPFREE)")).toBeInTheDocument();
      expect(screen.queryByText("−0,00 €")).not.toBeInTheDocument();
    });

    it("omits the row entirely when no code is applied", () => {
      cartState.current = cart();
      renderForm();

      expect(screen.queryByText(/Descuento/)).not.toBeInTheDocument();
    });
  });

  describe("pickup points (Sendcloud §3.3, §6)", () => {
    const PICKUP_RATE_ID = "d1e2f3a4-b5c6-4d7e-8f9a-0b1c2d3e4f5a";

    const emptyWeek = {
      monday: null,
      tuesday: null,
      wednesday: null,
      thursday: null,
      friday: null,
      saturday: [{ from: "08:00", to: "14:00" }],
      sunday: null,
    };
    const PILI = {
      id: "12188365",
      name: "PAPELERIA PILI",
      shopType: "servicepoint",
      street: "CALLE DE LA BATALLA DE LEPANTO",
      houseNumber: "",
      postalCode: "28001",
      city: "MADRID",
      countryCode: "ES",
      distanceMeters: 1089,
      openingHours: emptyWeek,
    };
    const LOCKER = { ...PILI, id: "17865593", name: "urbanwash", shopType: "locker" };

    function pickupQuote() {
      return quote({
        options: [
          {
            rateId: RATE_ID,
            name: { es: "A domicilio", en: "Home delivery" },
            currency: "EUR",
            priceGross: toMinor(1299),
            isFree: false,
            deliveryType: "HOME",
            carrierName: "UPS",
            transitDaysMin: 2,
            transitDaysMax: 2,
          },
          {
            rateId: PICKUP_RATE_ID,
            name: { es: "InPost punto de recogida", en: "InPost pickup point" },
            currency: "EUR",
            priceGross: toMinor(899),
            isFree: false,
            deliveryType: "SERVICE_POINT",
            carrierName: "InPost",
            transitDaysMin: 1,
            transitDaysMax: 2,
          },
        ],
      });
    }

    function submitButton(): HTMLElement {
      return screen.getByRole("button", { name: "Ir al pago" });
    }

    async function choosePickup(user: ReturnType<typeof userEvent.setup>) {
      await fillAddress(user);
      await user.click(await screen.findByRole("radio", { name: /InPost punto de recogida/ }));
    }

    beforeEach(() => {
      fetchShippingQuote.mockResolvedValue(pickupQuote());
      fetchServicePoints.mockResolvedValue({ status: "OK", points: [PILI, LOCKER] });
    });

    it("shows carrier · transit under each method name", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await fillAddress(user);

      expect(await screen.findByText("InPost · 1–2 días")).toBeInTheDocument();
      expect(screen.getByText("UPS · 2 días")).toBeInTheDocument();
    });

    it("renders the picker ONLY under the selected pickup method", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await fillAddress(user);
      await user.click(await screen.findByRole("radio", { name: /A domicilio/ }));
      expect(screen.queryByTestId("service-point-picker")).not.toBeInTheDocument();

      await user.click(screen.getByRole("radio", { name: /InPost punto de recogida/ }));

      expect(await screen.findByRole("group", { name: "Punto de recogida" })).toBeInTheDocument();
      await waitFor(() =>
        expect(fetchServicePoints).toHaveBeenCalledWith(
          { rateId: PICKUP_RATE_ID, countryCode: "ES", postalCode: "28001", city: "Madrid" },
          expect.anything(),
        ),
      );
    });

    it("keeps submit disabled, with a hint, until a point is chosen — then sends its id", async () => {
      startCheckout.mockResolvedValue({
        orderNumber: "NX-2026-000123",
        checkoutUrl: "https://pay.test/session/1",
      });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await choosePickup(user);

      expect(submitButton()).toBeDisabled();
      expect(screen.getByText("Elige un punto de recogida para continuar.")).toBeInTheDocument();
      expect(submitButton()).toHaveAttribute("aria-describedby", "service-point-hint");

      await pickPoint(user, /urbanwash/);
      expect(submitButton()).toBeEnabled();
      expect(screen.queryByText("Elige un punto de recogida para continuar.")).not.toBeInTheDocument();

      await user.click(submitButton());

      await waitFor(() => expect(startCheckout).toHaveBeenCalled());
      expect(startCheckout.mock.calls[0]?.[0]).toMatchObject({
        shippingMethodId: PICKUP_RATE_ID,
        servicePointId: "17865593",
      });
      // Handed to the processing page for THIS order.
      expect(JSON.parse(window.sessionStorage.getItem("nexum.checkout.servicePoint") ?? "null")).toEqual({
        orderNumber: "NX-2026-000123",
        name: "urbanwash",
        address: "CALLE DE LA BATALLA DE LEPANTO, 28001 MADRID",
      });
    });

    it("sends servicePointId: null for a home-delivery method", async () => {
      startCheckout.mockResolvedValue({
        orderNumber: "NX-2026-000123",
        checkoutUrl: "https://pay.test/session/1",
      });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await fillAddress(user);
      await user.click(await screen.findByRole("radio", { name: /A domicilio/ }));
      await user.click(submitButton());

      await waitFor(() => expect(startCheckout).toHaveBeenCalled());
      expect(startCheckout.mock.calls[0]?.[0]).toMatchObject({
        shippingMethodId: RATE_ID,
        servicePointId: null,
      });
      expect(window.sessionStorage.getItem("nexum.checkout.servicePoint")).toBeNull();
    });

    it("drops the chosen point when the destination changes", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await choosePickup(user);
      await pickPoint(user, /urbanwash/);
      expect(submitButton()).toBeEnabled();

      await user.type(screen.getByLabelText("Ciudad"), "x");

      expect(submitButton()).toBeDisabled();
    });

    it("drops the chosen point when the method changes", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await choosePickup(user);
      await pickPoint(user, /urbanwash/);

      await user.click(screen.getByRole("radio", { name: /A domicilio/ }));
      await user.click(screen.getByRole("radio", { name: /InPost punto de recogida/ }));

      expect(await screen.findByRole("combobox", { name: "Punto de recogida" })).toHaveValue("");
      expect(submitButton()).toBeDisabled();
    });

    it("translates SERVICE_POINT_UNAVAILABLE and asks for another point", async () => {
      startCheckout.mockRejectedValue(
        new ApiError(409, {
          code: "CONFLICT",
          reason: "SERVICE_POINT_UNAVAILABLE",
          message: "That pickup point is no longer available. Choose another.",
          requestId: "req-1",
        }),
      );
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await choosePickup(user);
      await pickPoint(user, /urbanwash/);
      await user.click(submitButton());

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("El punto de recogida elegido ya no está disponible");
      // Not the coarse CONFLICT copy ("Tu carrito ha cambiado"), and never the API's English.
      expect(alert).not.toHaveTextContent("carrito");
      expect(alert).not.toHaveTextContent("no longer available");
      expect(submitButton()).toBeDisabled();
    });

    it("translates SERVICE_POINT_REQUIRED from its reason, not its VALIDATION_FAILED code", async () => {
      startCheckout.mockRejectedValue(
        new ApiError(400, {
          code: "VALIDATION_FAILED",
          reason: "SERVICE_POINT_REQUIRED",
          message: "This shipping method needs a pickup point.",
          requestId: "req-1",
        }),
      );
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderForm();
      await choosePickup(user);
      await pickPoint(user, /urbanwash/);
      await user.click(submitButton());

      expect(await screen.findByRole("alert")).toHaveTextContent("Elige un punto de recogida para continuar.");
    });
  });
});
