import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toMinor, type CurrencyCode, type Product } from "@nexum/contracts";
import { ProductForm, buildPayload, toFormValues } from "./product-form";

const EUR = "EUR" as CurrencyCode;
const ISO = "2026-07-20T10:00:00.000Z";

function buildProduct(): Product {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    slug: "bpc-157",
    status: "ACTIVE",
    taxClass: "STANDARD",
    translations: [
      {
        locale: "es",
        name: "BPC-157",
        shortDescription: "Péptido",
        description: "Descripción",
      },
    ],
    variants: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        productId: "22222222-2222-4222-8222-222222222222",
        sku: "NX-BPC-10",
        name: { es: "10 mg", en: "10 mg" },
        options: {},
        price: {
          currency: EUR,
          net: toMinor(4132),
          tax: toMinor(867),
          gross: toMinor(4999),
          compareAtGross: toMinor(5999),
          taxRateBps: 2100,
        },
        weightGrams: 20,
        inventory: {
          variantId: "11111111-1111-4111-8111-111111111111",
          onHand: 12,
          reserved: 2,
          available: 10,
          lowStockThreshold: 5,
          allowBackorder: false,
        },
        batch: null,
        isActive: true,
        version: 3,
      },
    ],
    media: [],
    categories: [],
    restrictedCountries: [],
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
  };
}

/**
 * Build a form state whose single variant carries `overrides`.
 *
 * Exists so no test has to index into `values.variants[0]` — under
 * `noUncheckedIndexedAccess` that is `T | undefined`, and the obvious fix (`!`)
 * is banned repo-wide. Threading the override through the fixture keeps both the
 * compiler and the lint rule satisfied without weakening either.
 */
function withVariant(
  overrides: Partial<ReturnType<typeof validValues>["variants"][number]>,
) {
  const values = validValues();
  const [variant, ...rest] = values.variants;

  // Narrowed, not asserted. Without this the spread of a `T | undefined` makes
  // every field optional and the result stops satisfying ProductFormValues —
  // which is exactly what the compiler just caught.
  if (variant === undefined) {
    throw new Error("validValues() must define at least one variant");
  }

  return { ...values, variants: [{ ...variant, ...overrides }, ...rest] };
}

/** A minimal valid form state, so each test varies exactly one thing. */
function validValues() {
  return {
    slug: "bpc-157",
    status: "DRAFT" as const,
    taxClass: "STANDARD" as const,
    currency: EUR,
    translations: [
      {
        locale: "es" as const,
        name: "BPC-157",
        shortDescription: "Péptido",
        description: "Descripción",
      },
      { locale: "en" as const, name: "", shortDescription: "", description: "" },
    ],
    variants: [
      {
        key: "v1",
        sku: "NX-BPC-10",
        nameEs: "10 mg",
        nameEn: "10 mg",
        priceGross: "49.99",
        compareAtGross: "",
        weightGrams: "20",
        initialStock: "12",
        lowStockThreshold: "5",
        allowBackorder: false,
      },
    ],
  };
}

describe("buildPayload", () => {
  it("converts a major-unit price into integer minor units", () => {
    const result = buildPayload(validValues());

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 49.99 euros MUST become 4999 cents. Not 49.99, not 4999.0000001.
    expect(result.value.variants[0]?.priceGross).toBe(4999);
    expect(Number.isInteger(result.value.variants[0]?.priceGross)).toBe(true);
  });

  it("reports an unparseable price against the price field", () => {
    const result = buildPayload(withVariant({ priceGross: "forty nine" }));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["variants.0.priceGross"]).toBeDefined();
  });

  it("rejects a grouping separator rather than misreading it by 1000x", () => {
    const result = buildPayload(withVariant({ priceGross: "1,234.56" }));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["variants.0.priceGross"]).toContain("thousands separator");
  });

  it("treats an empty compare-at as 'no sale price', not as an error", () => {
    const result = buildPayload(validValues());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.variants[0]?.compareAtGross).toBeNull();
  });

  it("rejects a compare-at below the selling price", () => {
    // A negative discount is an unlawful price display in several EU member
    // states, not merely an odd-looking badge.
    const result = buildPayload(
      withVariant({ priceGross: "49.99", compareAtGross: "39.99" }),
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["variants.0.compareAtGross"]).toContain("at or above");
  });

  it("validates the slug against the contract, not a local copy of the rule", () => {
    const result = buildPayload({ ...validValues(), slug: "Not A Slug" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["slug"]).toBeDefined();
  });

  it("drops empty translations rather than sending blank copy", () => {
    // The English fields are untouched in validValues(); sending them as empty
    // strings would publish a product with a blank English name.
    const result = buildPayload(validValues());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.translations).toHaveLength(1);
    expect(result.value.translations[0]?.locale).toBe("es");
  });

  it("maps a translation error onto its locale, not its array index", () => {
    // "translations.0.name" means nothing to an operator looking at a box under
    // an "Español" heading.
    const values = validValues();
    const result = buildPayload({
      ...values,
      translations: [
        { locale: "es", name: "x".repeat(300), shortDescription: "", description: "" },
        { locale: "en", name: "", shortDescription: "", description: "" },
      ],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["translations.es.name"]).toBeDefined();
  });

  it("requires at least one translation", () => {
    const values = validValues();
    const result = buildPayload({
      ...values,
      translations: [
        { locale: "es", name: "", shortDescription: "", description: "" },
        { locale: "en", name: "", shortDescription: "", description: "" },
      ],
    });

    expect(result.ok).toBe(false);
  });

  it("sends null rather than {} when a variant has no per-locale name", () => {
    const result = buildPayload(withVariant({ nameEs: "", nameEn: "" }));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.variants[0]?.name).toBeNull();
  });
});

describe("toFormValues", () => {
  it("round-trips an existing price without changing it by a cent", () => {
    // Load an existing product, build a payload from it untouched, and the price
    // must come back byte-identical. This is the regression that a naive
    // `price / 100` then `* 100` would fail.
    const values = toFormValues(buildProduct(), EUR);
    expect(values.variants[0]?.priceGross).toBe("49.99");
    expect(values.variants[0]?.compareAtGross).toBe("59.99");

    const rebuilt = buildPayload(values);
    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(rebuilt.value.variants[0]?.priceGross).toBe(4999);
    expect(rebuilt.value.variants[0]?.compareAtGross).toBe(5999);
  });

  it("seeds blank defaults for a new product", () => {
    const values = toFormValues(undefined, EUR);
    expect(values.slug).toBe("");
    expect(values.status).toBe("DRAFT");
    expect(values.variants).toHaveLength(1);
  });

  it("exposes both locales even when the product only has one", () => {
    // Otherwise an operator can never ADD the English copy to a Spanish-only
    // product — there would be no field to type it into.
    const values = toFormValues(buildProduct(), EUR);
    expect(values.translations.map((t) => t.locale)).toEqual(["es", "en"]);
  });
});

describe("<ProductForm />", () => {
  it("submits a validated payload with minor-unit pricing", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {});

    render(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={onSubmit}
        submitLabel="Save product"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save product" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      slug: "bpc-157",
      variants: [{ priceGross: 4999, compareAtGross: 5999 }],
    });
  });

  it("does not call onSubmit when a price is invalid", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {});

    render(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={onSubmit}
        submitLabel="Save product"
      />,
    );

    const price = screen.getByLabelText("Price (EUR, incl. VAT)");
    await user.clear(price);
    await user.type(price, "49.999");
    await user.click(screen.getByRole("button", { name: "Save product" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/decimal places/i);
  });

  it("announces the validation failure through role=alert", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {});

    render(
      <ProductForm currency={EUR} onSubmit={onSubmit} submitLabel="Create product" />,
    );

    await user.click(screen.getByRole("button", { name: "Create product" }));

    // A blank new-product form must report its problems accessibly, not just as
    // red text a screen reader never reaches.
    expect(await screen.findAllByRole("alert")).not.toHaveLength(0);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("adds and removes variants but never removes the last one", async () => {
    const user = userEvent.setup();

    render(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={async () => {}}
        submitLabel="Save"
      />,
    );

    expect(screen.getAllByTestId("variant-row")).toHaveLength(1);
    // With one variant there is nothing to remove: the variant is the sellable
    // unit, so a product with none can never be bought.
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Add variant" }));
    expect(screen.getAllByTestId("variant-row")).toHaveLength(2);

    const removeButtons = screen.getAllByRole("button", { name: "Remove" });
    await user.click(removeButtons[0] as HTMLElement);
    expect(screen.getAllByTestId("variant-row")).toHaveLength(1);
  });

  it("re-enables the submit button after a failed save", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {
      throw new Error("API is down");
    });

    render(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={onSubmit}
        submitLabel="Save product"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Save product" }));

    // Leaving the button disabled after a failure strands the operator with no
    // way to retry.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save product" })).toBeEnabled(),
    );

    // And the failure must be VISIBLE. An async event handler that lets its
    // rejection escape produces an unhandled promise rejection: no error
    // boundary catches it, and the form looks like it saved.
    expect(await screen.findByRole("alert")).toHaveTextContent("API is down");
  });
});
