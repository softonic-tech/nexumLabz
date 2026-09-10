import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { toMinor, type CurrencyCode } from "@nexum/contracts";

import { ProductPreviewDialog, type PreviewVariant } from "./product-preview-dialog";
import esMessages from "../../../messages/es.json";

const EUR = "EUR" as CurrencyCode;
const form = esMessages.admin.productForm;

function variant(overrides: Partial<PreviewVariant> = {}): PreviewVariant {
  return {
    key: "v1",
    label: "5 mg",
    priceGross: toMinor(4999),
    compareAtGross: null,
    soldOut: false,
    ...overrides,
  };
}

function renderPreview(overrides: Partial<Parameters<typeof ProductPreviewDialog>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <ProductPreviewDialog
        open
        onClose={() => {}}
        locale="es"
        currency={EUR}
        name="Peptido 1"
        shortDescription="Resumen"
        description="<p>Descripción</p>"
        images={[]}
        variants={[variant()]}
        {...overrides}
      />
    </NextIntlClientProvider>,
  );
}

describe("<ProductPreviewDialog />", () => {
  it("draws the copy the operator has not saved yet", () => {
    renderPreview();

    expect(screen.getByText("Peptido 1")).toBeInTheDocument();
    expect(screen.getByText("Resumen")).toBeInTheDocument();
    // Through the same sanitiser the shop uses, so what is drawn here is what
    // will be stored — the region, not the raw markup.
    expect(
      screen.getByRole("region", { name: form.previewLabel }).textContent,
    ).not.toContain("<p>");
  });

  it("hides the picker unless the labels can tell the variants apart", () => {
    // THE STOREFRONT'S OWN CONDITION, mirrored. `product-purchase-panel.tsx`
    // gates on `variants.length > 1 && labels.some(l => l !== null)`. A preview
    // that showed a picker the shop will not show would be a lie about the very
    // thing this dialog exists to answer — and unnamed variants are exactly the
    // bug this whole change is fixing.
    const { unmount } = renderPreview({ variants: [variant()] });
    expect(
      screen.queryByRole("group", { name: form.preview.variantHeading }),
    ).not.toBeInTheDocument();
    unmount();

    renderPreview({
      variants: [
        variant({ key: "a", label: null }),
        variant({ key: "b", label: null }),
      ],
    });
    expect(
      screen.queryByRole("group", { name: form.preview.variantHeading }),
    ).not.toBeInTheDocument();
  });

  it("shows the picker once two variants carry a size", () => {
    renderPreview({
      variants: [
        variant({ key: "a", label: "5 mg" }),
        variant({ key: "b", label: "10 mg" }),
      ],
    });

    expect(
      screen.getByRole("group", { name: form.preview.variantHeading }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "10 mg" })).toBeInTheDocument();
  });

  it("says the buttons do nothing rather than looking live", () => {
    renderPreview();

    expect(screen.getByRole("button", { name: form.preview.addToCart })).toBeDisabled();
    expect(screen.getByText(form.preview.disabledHint)).toBeInTheDocument();
  });

  it("says so when there are no images, rather than drawing an empty frame", () => {
    renderPreview({ images: [] });

    expect(screen.getByText(form.preview.noImages)).toBeInTheDocument();
  });
});
