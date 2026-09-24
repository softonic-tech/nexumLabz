import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { CartTotals, Money } from "@nexum/contracts";
import { toMinor } from "@nexum/money";

import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";
import { FreeShippingHint } from "@/components/free-shipping-hint";

const THRESHOLD: Money = { amount: toMinor(25_000), currency: "EUR" };

function totals(subtotal: number, discountTotal = 0): CartTotals {
  return {
    currency: "EUR",
    subtotal: toMinor(subtotal),
    discountTotal: toMinor(discountTotal),
    shippingTotal: toMinor(0),
    taxTotal: toMinor(0),
    grandTotal: toMinor(subtotal - discountTotal),
  };
}

function renderHint(
  cartTotals: CartTotals,
  threshold: Money | null,
  locale: "es" | "en" = "es",
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "es" ? esMessages : enMessages}>
      <FreeShippingHint totals={cartTotals} threshold={threshold} locale={locale} />
    </NextIntlClientProvider>,
  );
}

/** Intl inserts a NARROW NO-BREAK SPACE before "€"; compare on plain spaces. */
function hintText(): string {
  return (screen.getByTestId("free-shipping-hint").textContent ?? "").replace(/\s/g, " ");
}

describe("FreeShippingHint", () => {
  it("tells a Spanish shopper how much is missing", () => {
    renderHint(totals(20_000), THRESHOLD);
    expect(hintText()).toBe("Te faltan 50,00 € para el envío gratis");
  });

  it("says so in English on /en", () => {
    renderHint(totals(20_000), THRESHOLD, "en");
    expect(hintText()).toContain("away from free shipping");
    expect(hintText()).toContain("50.00");
  });

  it("announces free shipping once the threshold is reached", () => {
    renderHint(totals(25_000), THRESHOLD);
    expect(hintText()).toBe("Envío gratis");
  });

  it("counts the discount — a €260 basket with €20 off is still €10 short", () => {
    renderHint(totals(26_000, 2_000), THRESHOLD);
    expect(hintText()).toBe("Te faltan 10,00 € para el envío gratis");
  });

  it("renders nothing when the API reports no store-wide threshold", () => {
    renderHint(totals(20_000), null);
    expect(screen.queryByTestId("free-shipping-hint")).not.toBeInTheDocument();
  });
});
