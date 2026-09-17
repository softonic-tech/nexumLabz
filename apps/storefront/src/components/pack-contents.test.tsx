import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PublicPackComponent } from "@nexum/contracts";

import { PackContents } from "@/components/pack-contents";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const CREATINE_ID = fixtureId(0);
const OMEGA_ID = fixtureId(1);

function component(
  id: string,
  slug: string,
  name: string,
  priceGross: number,
  overrides: Partial<PublicPackComponent> = {},
): PublicPackComponent {
  const variantId = fixtureId(2);
  return {
    product: buildProduct({
      id,
      slug,
      translations: [{ locale: "es", name }],
      variants: [buildVariant({ id: variantId, productId: id, priceGross })],
    }),
    variantId,
    quantity: 1,
    sortOrder: 0,
    ...overrides,
  };
}

describe("PackContents", () => {
  it("renders nothing for an empty component list", () => {
    const { container } = render(
      <PackContents components={[]} locale="es" heading="Este pack incluye" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("lists every component's name and price, and links to its own PDP", () => {
    const components = [
      component(CREATINE_ID, "creatina", "Creatina Monohidrato", 1999),
      component(OMEGA_ID, "omega-3", "Omega 3", 2999),
    ];

    render(<PackContents components={components} locale="es" heading="Este pack incluye" />);

    expect(screen.getByText("Este pack incluye")).toBeInTheDocument();
    expect(screen.getByText("Creatina Monohidrato")).toBeInTheDocument();
    expect(screen.getByText("Omega 3")).toBeInTheDocument();
    expect(screen.getByText(/19,99/)).toBeInTheDocument();
    expect(screen.getByText(/29,99/)).toBeInTheDocument();

    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/products/creatina",
      "/products/omega-3",
    ]);
  });

  it("renders in the admin's chosen order — the order it receives, unchanged", () => {
    const components = [
      component(OMEGA_ID, "omega-3", "Omega 3", 2999),
      component(CREATINE_ID, "creatina", "Creatina Monohidrato", 1999),
    ];

    render(<PackContents components={components} locale="es" heading="Este pack incluye" />);

    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/products/omega-3",
      "/products/creatina",
    ]);
  });

  it("prices from the PINNED variant, never the cheapest one — the bug this schema exists to prevent", () => {
    const cheapId = fixtureId(2);
    const pinnedId = fixtureId(3);
    const product = buildProduct({
      id: CREATINE_ID,
      slug: "reta",
      translations: [{ locale: "es", name: "Reta" }],
      variants: [
        buildVariant({ id: cheapId, productId: CREATINE_ID, priceGross: 999, name: { es: "10 mg" } }),
        buildVariant({ id: pinnedId, productId: CREATINE_ID, priceGross: 4999, name: { es: "20 mg" } }),
      ],
    });

    render(
      <PackContents
        components={[{ product, variantId: pinnedId, quantity: 1, sortOrder: 0 }]}
        locale="es"
        heading="Este pack incluye"
      />,
    );

    // The pinned (more expensive, higher-dose) variant's price and label —
    // never the cheaper 10 mg variant's, even though it sorts first.
    expect(screen.getByText(/49,99/)).toBeInTheDocument();
    expect(screen.queryByText("9,99 €")).not.toBeInTheDocument();
    expect(screen.getByText(/20 mg/)).toBeInTheDocument();
  });

  it("shows the quantity when a component claims more than one unit", () => {
    const components = [component(CREATINE_ID, "creatina", "Creatina Monohidrato", 1999, { quantity: 5 })];

    render(<PackContents components={components} locale="es" heading="Este pack incluye" />);

    expect(screen.getByText(/×5/)).toBeInTheDocument();
  });

  it("omits the quantity marker for an ordinary quantity-1 component", () => {
    const components = [component(CREATINE_ID, "creatina", "Creatina Monohidrato", 1999)];

    render(<PackContents components={components} locale="es" heading="Este pack incluye" />);

    expect(screen.queryByText(/×1/)).not.toBeInTheDocument();
  });

  it("still renders the row, without a price, when the pinned variant is no longer active", () => {
    const missingVariantId = fixtureId(9);
    const product = buildProduct({
      id: CREATINE_ID,
      slug: "creatina",
      translations: [{ locale: "es", name: "Creatina Monohidrato" }],
      // The pinned variant simply is not among the ACTIVE variants the API
      // returned — the same shape a deactivated pinned variant produces.
      variants: [buildVariant({ id: fixtureId(2), productId: CREATINE_ID, priceGross: 1999 })],
    });

    render(
      <PackContents
        components={[{ product, variantId: missingVariantId, quantity: 1, sortOrder: 0 }]}
        locale="es"
        heading="Este pack incluye"
      />,
    );

    expect(screen.getByText("Creatina Monohidrato")).toBeInTheDocument();
    expect(screen.queryByText(/19,99/)).not.toBeInTheDocument();
  });
});
