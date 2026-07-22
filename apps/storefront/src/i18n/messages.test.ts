import { describe, expect, it } from "vitest";

import { MessageCatalogError, loadMessages, messageCatalogSchema } from "./messages";

/**
 * The message catalogs are the app's entire user-facing surface, and until this
 * module existed they entered it through a template-literal `import()` — an
 * expression TypeScript cannot resolve, so the whole catalog was an `any` that
 * nothing validated.
 *
 * These tests cover the half a type cannot: that the loader actually refuses a
 * catalog which is not a message tree, and that the two locales stay in step.
 */

/**
 * Every leaf path in a message tree, as `namespace.key` strings.
 *
 * Arrays collapse to the array path itself: their CONTENTS are copy that will
 * legitimately differ in length between locales (a Spanish legal clause may need
 * two sentences where English needs one). What must not differ is which keys
 * exist.
 */
function leafPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  if (Array.isArray(value)) return [`${prefix}[]`];

  return Object.entries(value).flatMap(([key, child]) =>
    leafPaths(child, prefix === "" ? key : `${prefix}.${key}`),
  );
}

describe("loadMessages", () => {
  it("returns a catalog for every routed locale", () => {
    expect(Object.keys(loadMessages("es")).length).toBeGreaterThan(0);
    expect(Object.keys(loadMessages("en")).length).toBeGreaterThan(0);
  });

  it("returns the SAME object on repeated calls, not a rebuilt copy", () => {
    // The parse is a gate, not a transform. Rebuilding the catalog per request
    // would allocate the whole tree again on every page render for no gain.
    expect(loadMessages("es")).toBe(loadMessages("es"));
  });

  it("keeps the two locales at key parity", () => {
    // The compile-time `satisfies Record<Locale, MessageCatalog>` proves English
    // has everything Spanish has. This proves the converse — an English-only key
    // is a translation nobody will ever see, and points at a rename half-done.
    const spanish = leafPaths(loadMessages("es")).sort();
    const english = leafPaths(loadMessages("en")).sort();

    expect(english).toEqual(spanish);
  });

  it("carries the compliance and locale-switch strings the layout depends on", () => {
    // The EU food-supplement disclaimer renders from the root layout's <Footer />
    // in both locales; a missing key there is a compliance defect, not a typo.
    for (const locale of ["es", "en"] as const) {
      expect(leafPaths(loadMessages(locale))).toContain("footer.disclaimer");
    }
  });
});

describe("messageCatalogSchema", () => {
  it("accepts strings, nested namespaces and arrays of entries", () => {
    const catalog = {
      common: { brand: "Nexum Labs", nav: { products: "Productos" } },
      faq: [{ q: "¿Envíos?", a: "Sí." }],
      marquee: { items: ["uno", "dos"] },
    };

    expect(messageCatalogSchema.safeParse(catalog).success).toBe(true);
  });

  it("rejects a numeric leaf, which next-intl would render as a bare number", () => {
    expect(messageCatalogSchema.safeParse({ cart: { total: 42 } }).success).toBe(false);
  });

  it("rejects a null leaf — the shape a half-deleted key leaves behind", () => {
    expect(messageCatalogSchema.safeParse({ cart: { title: null } }).success).toBe(false);
  });

  it("rejects a catalog that is not an object at all", () => {
    expect(messageCatalogSchema.safeParse("es").success).toBe(false);
    expect(messageCatalogSchema.safeParse(null).success).toBe(false);
  });
});

describe("MessageCatalogError", () => {
  it("names the locale and the first failing paths, so the fix is obvious", () => {
    const parsed = messageCatalogSchema.safeParse({ cart: { total: 42 } });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const error = new MessageCatalogError("en", parsed.error.issues);

    expect(error).toBeInstanceOf(Error);
    expect(error.locale).toBe("en");
    expect(error.message).toContain('"en"');
    expect(error.message).toContain("cart.total");
  });
});
