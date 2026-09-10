import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { toMinor, type CurrencyCode, type Product } from "@nexum/contracts";

import {
  ProductForm,
  buildPayload,
  toFormValues,
  type ProductFormMessages,
} from "./product-form";
import esMessages from "../../../messages/es.json";

const EUR = "EUR" as CurrencyCode;
const ISO = "2026-07-20T10:00:00.000Z";

const form = esMessages.admin.productForm;

/**
 * The translated copy the pure builder needs, taken from the REAL catalogue.
 *
 * `buildPayload` takes its messages as an argument precisely so it can stay a
 * pure function with no provider — and reading them from `es.json` here rather
 * than retyping them means a reworded price error fails this file instead of
 * quietly diverging from what an operator actually reads.
 */
const messages: ProductFormMessages = {
  money: esMessages.admin.common.moneyErrors,
  compareAtTooLow: form.fieldErrors.COMPARE_AT_TOO_LOW,
  notAWholeNumber: form.fieldErrors.NOT_A_WHOLE_NUMBER,
  notWholeGrams: form.fieldErrors.NOT_WHOLE_GRAMS,
};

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

/** Every render needs the provider now: the form reads four namespaces. */
function renderForm(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("buildPayload", () => {
  it("converts a major-unit price into integer minor units", () => {
    const result = buildPayload(validValues(), messages);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 49.99 euros MUST become 4999 cents. Not 49.99, not 4999.0000001.
    expect(result.value.variants[0]?.priceGross).toBe(4999);
    expect(Number.isInteger(result.value.variants[0]?.priceGross)).toBe(true);
  });

  it("reports an unparseable price against the price field", () => {
    const result = buildPayload(withVariant({ priceGross: "forty nine" }), messages);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["variants.0.priceGross"]).toBeDefined();
  });

  it("rejects a grouping separator rather than misreading it by 1000x", () => {
    const result = buildPayload(withVariant({ priceGross: "1,234.56" }), messages);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The TRANSLATED message, not the parser's code: what the operator reads is
    // what is asserted, and it comes from the catalogue.
    expect(result.errors["variants.0.priceGross"]).toBe(
      esMessages.admin.common.moneyErrors.GROUPING_SEPARATOR,
    );
  });

  it("treats an empty compare-at as 'no sale price', not as an error", () => {
    const result = buildPayload(validValues(), messages);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.variants[0]?.compareAtGross).toBeNull();
  });

  it("rejects a compare-at below the selling price", () => {
    // A negative discount is an unlawful price display in several EU member
    // states, not merely an odd-looking badge.
    const result = buildPayload(
      withVariant({ priceGross: "49.99", compareAtGross: "39.99" }),
      messages,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["variants.0.compareAtGross"]).toBe(messages.compareAtTooLow);
  });

  it("validates the slug against the contract, not a local copy of the rule", () => {
    const result = buildPayload({ ...validValues(), slug: "Not A Slug" }, messages);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["slug"]).toBeDefined();
  });

  it("drops empty translations rather than sending blank copy", () => {
    // The English fields are untouched in validValues(); sending them as empty
    // strings would publish a product with a blank English name.
    const result = buildPayload(validValues(), messages);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.translations).toHaveLength(1);
    expect(result.value.translations[0]?.locale).toBe("es");
  });

  it("maps a translation error onto its locale, not its array index", () => {
    // "translations.0.name" means nothing to an operator looking at a box under
    // an "Español" heading.
    const values = validValues();
    const result = buildPayload(
      {
        ...values,
        translations: [
          { locale: "es", name: "x".repeat(300), shortDescription: "", description: "" },
          { locale: "en", name: "", shortDescription: "", description: "" },
        ],
      },
      messages,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors["translations.es.name"]).toBeDefined();
  });

  it("requires at least one translation", () => {
    const values = validValues();
    const result = buildPayload(
      {
        ...values,
        translations: [
          { locale: "es", name: "", shortDescription: "", description: "" },
          { locale: "en", name: "", shortDescription: "", description: "" },
        ],
      },
      messages,
    );

    expect(result.ok).toBe(false);
  });

  it("sends null rather than {} when a variant has no per-locale name", () => {
    const result = buildPayload(withVariant({ nameEs: "", nameEn: "" }), messages);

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

    const rebuilt = buildPayload(values, messages);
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

  it("carries a variant's per-locale name even though no input shows it", () => {
    // There is no "Nombre" box for a variant, and saving must not erase what the
    // form cannot display.
    const values = toFormValues(buildProduct(), EUR);
    const rebuilt = buildPayload(values, messages);
    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(rebuilt.value.variants[0]?.name).toEqual({ es: "10 mg", en: "10 mg" });
  });
});

describe("<ProductForm />", () => {
  it("submits a validated payload with minor-unit pricing", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {});

    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={onSubmit}
        submitLabel={form.submitSave}
      />,
    );

    await user.click(screen.getByRole("button", { name: form.submitSave }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      slug: "bpc-157",
      variants: [{ priceGross: 4999, compareAtGross: 5999 }],
    });
  });

  it("does not call onSubmit when a price is invalid", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {});

    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={onSubmit}
        submitLabel={form.submitSave}
      />,
    );

    const price = screen.getByLabelText(form.priceLabel.replace("{currency}", EUR));
    await user.clear(price);
    await user.type(price, "49.999");
    await user.click(screen.getByRole("button", { name: form.submitSave }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(await screen.findByText(esMessages.admin.common.moneyErrors.TOO_MANY_DECIMALS)).toBeInTheDocument();
  });

  it("announces the validation failure through role=alert", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {});

    renderForm(
      <ProductForm currency={EUR} onSubmit={onSubmit} submitLabel={form.submitCreate} />,
    );

    await user.click(screen.getByRole("button", { name: form.submitCreate }));

    // A blank new-product form must report its problems accessibly, not just as
    // red text a screen reader never reaches.
    expect(await screen.findAllByRole("alert")).not.toHaveLength(0);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("adds and removes variants but never removes the last one", async () => {
    const user = userEvent.setup();

    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={async () => {}}
        submitLabel={form.submitSave}
      />,
    );

    expect(screen.getAllByTestId("variant-row")).toHaveLength(1);
    // With one variant there is nothing to remove: the variant is the sellable
    // unit, so a product with none can never be bought.
    expect(screen.queryByRole("button", { name: form.removeVariant })).toBeNull();

    await user.click(screen.getByRole("button", { name: form.addVariant }));
    expect(screen.getAllByTestId("variant-row")).toHaveLength(2);

    const removeButtons = screen.getAllByRole("button", { name: form.removeVariant });
    await user.click(removeButtons[0] as HTMLElement);
    expect(screen.getAllByTestId("variant-row")).toHaveLength(1);
  });

  it("re-enables the submit button after a failed save", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(async () => {
      throw new Error("API is down");
    });

    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={onSubmit}
        submitLabel={form.submitSave}
      />,
    );

    await user.click(screen.getByRole("button", { name: form.submitSave }));

    // Leaving the button disabled after a failure strands the operator with no
    // way to retry.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: form.submitSave })).toBeEnabled(),
    );

    // And the failure must be VISIBLE. An async event handler that lets its
    // rejection escape produces an unhandled promise rejection: no error
    // boundary catches it, and the form looks like it saved.
    expect(await screen.findByRole("alert")).toHaveTextContent("API is down");
  });

  /**
   * THE FREEZE, asserted directly — it had no test at all before this rewrite,
   * which made it the easiest thing in the form to lose: swap a `<fieldset>` for
   * a `<div>` and every panel keeps its paint while the whole form quietly stops
   * disabling on submit.
   */
  it("freezes every field while the save is in flight", async () => {
    const user = userEvent.setup();
    let release: (() => void) | undefined;
    const onSubmit = vi.fn<(value: unknown) => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );

    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={onSubmit}
        submitLabel={form.submitSave}
      />,
    );

    const slug = screen.getByLabelText(form.slugLabel);
    expect(slug).toBeEnabled();

    await user.click(screen.getByRole("button", { name: form.submitSave }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));

    // Fields in DIFFERENT panels from one another: the freeze belongs to every
    // fieldset, not to a prop threaded into one input.
    expect(slug).toBeDisabled();
    for (const name of screen.getAllByLabelText(form.nameLabel, { selector: "input" })) {
      expect(name).toBeDisabled();
    }

    release?.();
    await waitFor(() => expect(slug).toBeEnabled());
  });

  it("names each panel with its legend", () => {
    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={async () => {}}
        submitLabel={form.submitSave}
      />,
    );

    // A `<legend>` is what gives a `<fieldset>` its accessible name, and the
    // name is what a screen reader announces before every field inside it.
    // Losing it is invisible on screen and total in the accessibility tree.
    expect(screen.getByRole("group", { name: form.productTitle })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: form.variantsTitle })).toBeInTheDocument();
    expect(
      screen.getByRole("group", {
        name: form.sectionCopy.replace("{language}", "Español"),
      }),
    ).toBeInTheDocument();
  });

  it("counts the empty fields in the locale that is behind", async () => {
    const user = userEvent.setup();

    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={async () => {}}
        submitLabel={form.submitSave}
      />,
    );

    // The fixture has Spanish copy and no English at all: three empty fields,
    // which is the whole point of drawing the two locales side by side.
    expect(screen.getByText("3 campos vacíos")).toBeInTheDocument();

    const englishName = screen.getAllByLabelText(form.nameLabel, { selector: "input" })[1];
    if (englishName === undefined) {
      throw new Error("both locale columns must render a name field");
    }
    await user.type(englishName, "BPC-157");
    expect(screen.getByText("2 campos vacíos")).toBeInTheDocument();
  });

  it("shows the unsaved-changes marker only once something has changed", async () => {
    const user = userEvent.setup();

    renderForm(
      <ProductForm
        product={buildProduct()}
        currency={EUR}
        onSubmit={async () => {}}
        submitLabel={form.submitSave}
      />,
    );

    expect(screen.queryByText(form.unsavedChanges)).toBeNull();

    await user.type(screen.getByLabelText(form.slugLabel), "-x");
    expect(screen.getByText(form.unsavedChanges)).toBeInTheDocument();
  });
});
