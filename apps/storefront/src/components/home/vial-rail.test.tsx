import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VialRail } from "@/components/home/vial-rail";
import { buildCategory, buildMedia, buildProduct, fixtureId } from "@/test/catalog-fixtures";

/**
 * The home page's centre-zoom product rail.
 *
 * WHAT IS WORTH PROTECTING, and it is not the animation.
 *
 * The rail DUPLICATES its product list to make the CSS loop seamless, so every
 * product appears twice. Two consequences follow, and both are the kind of thing
 * that regresses quietly: React keys must carry the position as well as the id
 * (a duplicate key warning here is indistinguishable from the one that would
 * report a genuinely repeated row), and the accessible name of each card must
 * come from the product rather than from anything positional.
 *
 * EVERY NAME IS LOCALE-RESOLVED. The rail takes a `locale` and passes it to
 * `productName` / `categoryName` / `mediaAlt`. A card whose alt text or category
 * tag fell back to Spanish on `/en` is a defect no type can catch.
 *
 * The effect is guarded rather than exercised: `IntersectionObserver` does not
 * exist in jsdom and `matchMedia` does not either, so both are stubbed. The stub
 * reports "reduced motion", which is the branch that returns early — the zoom is
 * decorative, and asserting on `requestAnimationFrame` timing would test the
 * browser rather than the component.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    "aria-label"?: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const observe = vi.fn();
const disconnect = vi.fn();

/**
 * `matches: true` IS "prefers reduced motion", the branch the effect returns
 * early from. That is the default here so the rendering assertions never depend
 * on an animation frame; the two tests that care about the observer opt out.
 */
function stubMotion(prefersReducedMotion: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: prefersReducedMotion,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

beforeEach(() => {
  stubMotion(true);
  vi.stubGlobal(
    "IntersectionObserver",
    vi.fn(() => ({ observe, disconnect, unobserve: vi.fn(), takeRecords: () => [] })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  observe.mockClear();
  disconnect.mockClear();
});

const PRODUCT = buildProduct({
  id: fixtureId(0),
  slug: "creatine-monohydrate",
  translations: [
    { locale: "es", name: "Creatina Monohidrato" },
    { locale: "en", name: "Creatine Monohydrate" },
  ],
  categories: [buildCategory({ slug: "rendimiento", name: { es: "Rendimiento", en: "Performance" } })],
});

describe("VialRail", () => {
  it("names every card from the product, in the active locale", () => {
    render(<VialRail products={[PRODUCT]} locale="en" />);

    // Doubled for the seamless loop, so the SAME accessible name appears twice —
    // which is exactly what a `getAllBy` asserting length 2 pins down.
    expect(screen.getAllByRole("link", { name: "Creatine Monohydrate" })).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "Creatina Monohidrato" })).not.toBeInTheDocument();
  });

  it("labels the category tag in the active locale too", () => {
    render(<VialRail products={[PRODUCT]} locale="es" />);

    expect(screen.getAllByText("Rendimiento")).toHaveLength(2);
  });

  it("links each card at the product's own detail route", () => {
    render(<VialRail products={[PRODUCT]} locale="es" />);

    for (const link of screen.getAllByRole("link")) {
      expect(link).toHaveAttribute("href", "/products/creatine-monohydrate");
    }
  });

  it("does not collide React keys across the duplicated half", () => {
    // The key carries the POSITION as well as the id, precisely because the list
    // is doubled. A duplicate-key warning must stay meaningful.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(<VialRail products={[PRODUCT, buildProduct({ id: fixtureId(1), slug: "omega-3" })]} locale="es" />);

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("renders the product image with locale-resolved alt text", () => {
    const withMedia = buildProduct({
      id: fixtureId(0),
      slug: "creatine-monohydrate",
      media: [buildMedia({ alt: { es: "Bote de creatina", en: "Creatine tub" } })],
    });

    render(<VialRail products={[withMedia]} locale="en" />);

    expect(screen.getAllByAltText("Creatine tub")).toHaveLength(2);
  });

  it("falls back to the CSS vial when a product has no imagery", () => {
    // A product with `media: []` must still occupy a card. The old behaviour —
    // an empty box — read as a broken image rather than as an absent one.
    const { container } = render(<VialRail products={[PRODUCT]} locale="es" />);

    expect(container.querySelectorAll(".vial")).toHaveLength(2);
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders an empty rail rather than throwing when there are no products", () => {
    const { container } = render(<VialRail products={[]} locale="es" />);

    expect(container.querySelector(".vrail__track")?.childElementCount).toBe(0);
  });

  it("starts no animation at all under prefers-reduced-motion", () => {
    // The zoom is decorative, and a visitor who has asked the platform to stop
    // moving things must not get a `requestAnimationFrame` loop running for as
    // long as the home page is open.
    render(<VialRail products={[PRODUCT]} locale="es" />);

    expect(observe).not.toHaveBeenCalled();
  });

  it("observes the rail and disconnects on unmount", () => {
    // The loop is a `requestAnimationFrame` chain gated on visibility. An
    // observer left connected after unmount is a frame loop that never stops.
    stubMotion(false);

    const view = render(<VialRail products={[PRODUCT]} locale="es" />);
    expect(observe).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
