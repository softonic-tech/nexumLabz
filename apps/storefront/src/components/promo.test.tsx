import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Promotion } from "@nexum/contracts";

import esMessages from "../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { PromoBanner } from "@/components/promo";

const BLACK_MONTH: Promotion = {
  kind: "BUY_ONE_GET_ONE",
  startsAt: "2026-11-17T15:04:00.000Z",
  endsAt: "2026-12-17T22:59:59.000Z",
};

function renderBanner() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages} timeZone="Europe/Madrid">
      <PromoBanner promotion={BLACK_MONTH} />
    </NextIntlClientProvider>,
  );
}

describe("PromoBanner — the Black Month design", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("says BLACK MONTH, 2×1 on everything, and counts down to the real end", () => {
    // 2 days, 3 h, 4 min, 5 s before the end.
    vi.setSystemTime(Date.parse(BLACK_MONTH.endsAt) - ((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000);
    renderBanner();

    const banner = screen.getByTestId("promo-banner");
    expect(screen.getByRole("heading", { name: "Black Month" })).toBeInTheDocument();
    expect(banner).toHaveTextContent("2×1");
    expect(banner).toHaveTextContent("En todos los productos");
    expect(banner).toHaveTextContent("Compra uno, llévate otro gratis");
    expect(screen.getByTestId("promo-countdown")).toHaveTextContent("02Días03Horas04Min05Seg");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("promo-countdown")).toHaveTextContent("04Min04Seg");
  });

  it("leads to the shop, and states the end in the shop's own time", () => {
    vi.setSystemTime(Date.parse("2026-11-20T12:00:00Z"));
    renderBanner();

    expect(screen.getByRole("link", { name: /Ver productos/ })).toHaveAttribute("href", "/products");
    // 22:59:59Z on 17 December is 23:59 in Madrid.
    expect(screen.getByTestId("promo-banner")).toHaveTextContent(/Hasta el 17\/12,? 23:59/);
    expect(screen.getByTestId("promo-banner")).toHaveTextContent("No incluye el agua bacteriostática");
  });

  it("is gone once the promotion has ended", () => {
    vi.setSystemTime(Date.parse(BLACK_MONTH.endsAt) + 1000);
    renderBanner();

    expect(screen.queryByTestId("promo-banner")).toBeNull();
  });
});
