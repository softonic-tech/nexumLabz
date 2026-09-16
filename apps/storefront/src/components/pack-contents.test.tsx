import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PublicProduct } from "@nexum/contracts";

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

function component(id: string, slug: string, name: string, priceGross: number): PublicProduct {
  return buildProduct({
    id,
    slug,
    translations: [{ locale: "es", name }],
    variants: [buildVariant({ id: fixtureId(2), productId: id, priceGross })],
  });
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
});
