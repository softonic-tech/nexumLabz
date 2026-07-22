import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BestSellersCarousel } from "@/components/home/best-sellers-carousel";
import { buildProduct } from "@/test/catalog-fixtures";

/**
 * The best-seller rail's accessible surface.
 *
 * WHAT THIS PROTECTS. The two scroll controls are chevron SVGs with no visible
 * text, so their `aria-label` is the ONLY name a screen reader announces — and
 * both were hardcoded `"Previous"` / `"Next"`, which meant a Spanish visitor
 * heard English on the home page. The component is a client component and
 * cannot reach the server page's translator, so the labels arrive as props
 * exactly as `badgeLabel` and `viewDetailsLabel` already did; these tests assert
 * the props are what reach the DOM, and `home-page.test.tsx` asserts the page
 * looks them up rather than passing literals.
 *
 * `@/i18n/navigation` is mocked because it resolves locale-prefixed hrefs
 * against Next's router, which does not exist under jsdom.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function renderRail(locale: "es" | "en" = "es") {
  const labels =
    locale === "es"
      ? { previous: "Anterior", next: "Siguiente" }
      : { previous: "Previous", next: "Next" };

  return render(
    <BestSellersCarousel
      products={[
        buildProduct({
          slug: "creatine",
          translations: [
            { locale: "es", name: "Creatina" },
            { locale: "en", name: "Creatine" },
          ],
        }),
      ]}
      badgeLabel="Verificado"
      viewDetailsLabel="Ver detalles"
      previousLabel={labels.previous}
      nextLabel={labels.next}
      locale={locale}
    />,
  );
}

describe("BestSellersCarousel", () => {
  it("names both scroll buttons from the translated props", () => {
    renderRail("es");

    expect(screen.getByRole("button", { name: "Anterior" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeInTheDocument();
  });

  it("has no English label left in the Spanish rail", () => {
    // The literal regression: `aria-label="Previous"` survived every other
    // translation pass because it is invisible to a sighted reviewer.
    renderRail("es");

    expect(screen.queryByRole("button", { name: "Previous" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });

  it("uses the English labels on the English rail", () => {
    renderRail("en");

    expect(screen.getByRole("button", { name: "Previous" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
  });
});
