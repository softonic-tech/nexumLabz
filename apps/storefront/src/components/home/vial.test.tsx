import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Vial } from "@/components/home/vial";

/**
 * The CSS-only vial that stands in for a product with no photograph.
 *
 * It renders no text, so there is nothing to translate and nothing to query by
 * role. What it DOES carry is a tone modifier class, and that class is the whole
 * contract between this component and `globals.css`: `VialRail` picks a tone per
 * card position, and a renamed or mis-defaulted modifier produces an unstyled
 * box rather than an error. That is the failure these tests catch.
 *
 * It is also purely decorative, which is why it must stay out of the
 * accessibility tree's text — `VialRail` supplies the accessible name on the
 * link that wraps it.
 */

function toneClass(container: HTMLElement): string {
  const root = container.firstElementChild;
  if (root === null) throw new Error("Vial rendered nothing");
  return root.className;
}

describe("Vial", () => {
  it("defaults to the clear tone", () => {
    // `VialRail` indexes a three-tone tuple under `noUncheckedIndexedAccess` and
    // falls back to "clear"; the default here is what makes that fallback silent
    // rather than a class of `vial--undefined`.
    const { container } = render(<Vial />);
    expect(toneClass(container)).toBe("vial vial--clear");
  });

  it("applies each tone as a modifier class", () => {
    for (const tone of ["amber", "clear", "copper"] as const) {
      const { container } = render(<Vial tone={tone} />);
      expect(toneClass(container)).toBe(`vial vial--${tone}`);
    }
  });

  it("renders the cap, collar, body and label the stylesheet targets", () => {
    // Four elements, not one: the shape is built from them in `globals.css`.
    const { container } = render(<Vial />);

    for (const selector of [".vial__cap", ".vial__collar", ".vial__body", ".vial__label"]) {
      expect(container.querySelector(selector)).not.toBeNull();
    }
  });

  it("contributes no text to the page", () => {
    // Decorative. The accessible name of a rail card comes from the product, and
    // a stray character here would be announced in place of nothing.
    const { container } = render(<Vial tone="copper" />);
    expect(container.textContent).toBe("");
  });
});
