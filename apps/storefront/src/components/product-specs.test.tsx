import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Money } from "@nexum/contracts";

import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";
import { SelectedVariantProvider, useSelectedVariant } from "@/components/selected-variant";

/**
 * The product spec block: PUREZA · FORMA · DESPACHO, the checklist, and the
 * optional certificate link.
 *
 * WHAT IS AT STAKE. Every figure here is a claim to a consumer. Purity must be
 * the DISPLAYED variant's own measured figure (falling back to the product's
 * declared label only when no batch exists), the form label must be a
 * translated one, and the certificate link must never embed an expiring
 * signed URL — it points at the API's stable redirect for the SELECTED variant.
 */

const { thresholdRef } = vi.hoisted(() => ({
  thresholdRef: { current: null as Money | null },
}));

vi.mock("@/lib/cart/use-free-shipping-threshold", () => ({
  useFreeShippingThreshold: () => thresholdRef.current,
}));

import { ProductSpecs } from "./product-specs";

const VARIANT_A = fixtureId(1);
const VARIANT_B = fixtureId(5);

/** Clicks the provider's selection without dragging the real purchase panel in. */
function Picker() {
  const { variants, select } = useSelectedVariant();
  return (
    <div>
      {variants.map((variant) => (
        <button key={variant.id} type="button" onClick={() => select(variant.id)}>
          {`pick-${variant.id}`}
        </button>
      ))}
    </div>
  );
}

function renderSpecs(
  product: ReturnType<typeof buildProduct>,
  locale: "es" | "en" = "es",
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "es" ? esMessages : enMessages}>
      <SelectedVariantProvider variants={product.variants}>
        <Picker />
        <ProductSpecs product={product} locale={locale} />
      </SelectedVariantProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  thresholdRef.current = null;
});

describe("ProductSpecs — the three cells", () => {
  it("shows the displayed variant's batch purity and method, in es", async () => {
    const product = buildProduct({
      variants: [
        buildVariant({
          batch: { lotCode: "LOT-7", purityPercent: 99.42, testMethod: "HPLC" },
        }),
      ],
      purityLabel: "≥98% HPLC",
    });

    renderSpecs(product, "es");

    // The batch figure WINS over the product-level fallback.
    expect(screen.getByTestId("spec-purity")).toHaveTextContent("≥99,42% HPLC");
    expect(screen.getByText("Pureza")).toBeInTheDocument();
    expect(screen.getByText("LOT-7", { exact: false })).toBeInTheDocument();
  });

  it("formats the purity figure for en", async () => {
    const product = buildProduct({
      variants: [
        buildVariant({ batch: { lotCode: "LOT-7", purityPercent: 99.42, testMethod: "HPLC" } }),
      ],
    });

    renderSpecs(product, "en");

    expect(screen.getByTestId("spec-purity")).toHaveTextContent("≥99.42% HPLC");
    expect(screen.getByText("Purity")).toBeInTheDocument();
  });

  it("falls back to the product-level purity label when no batch exists", async () => {
    const product = buildProduct({ purityLabel: "≥99% HPLC" });

    renderSpecs(product, "es");

    expect(screen.getByTestId("spec-purity")).toHaveTextContent("≥99% HPLC");
  });

  it("omits the purity cell entirely when there is neither a batch nor a fallback", async () => {
    renderSpecs(buildProduct({}), "es");

    expect(screen.queryByTestId("spec-purity")).not.toBeInTheDocument();
    expect(screen.queryByText("Pureza")).not.toBeInTheDocument();
    // The other two cells still render.
    expect(screen.getByText("Forma")).toBeInTheDocument();
    expect(screen.getByText("Despacho")).toBeInTheDocument();
  });

  it("follows the SELECTED variant, not the first one with a batch", async () => {
    const product = buildProduct({
      variants: [
        buildVariant({
          id: VARIANT_A,
          batch: { lotCode: "LOT-A", purityPercent: 99.1, testMethod: "HPLC" },
        }),
        buildVariant({
          id: VARIANT_B,
          sku: "NX-B",
          batch: { lotCode: "LOT-B", purityPercent: 98.5, testMethod: "LC-MS" },
        }),
      ],
    });

    renderSpecs(product, "en");
    await userEvent.click(screen.getByRole("button", { name: `pick-${VARIANT_B}` }));

    expect(screen.getByTestId("spec-purity")).toHaveTextContent("≥98.5% LC-MS");
  });

  it("renders the translated form label in both locales", async () => {
    const product = buildProduct({ form: "SOLUTION" });

    const { unmount } = renderSpecs(product, "es");
    expect(screen.getByTestId("spec-form")).toHaveTextContent("Solución");
    unmount();

    renderSpecs(product, "en");
    expect(screen.getByTestId("spec-form")).toHaveTextContent("Solution");
  });

  it("defaults to lyophilized, the contract default", async () => {
    renderSpecs(buildProduct({}), "es");

    expect(screen.getByTestId("spec-form")).toHaveTextContent("Liofilizado");
  });

  it("states the dispatch claim from ONE message key, not a same-day promise", async () => {
    renderSpecs(buildProduct({}), "es");

    const dispatch = esMessages.product.specs.dispatch;
    expect(screen.getByTestId("spec-dispatch")).toHaveTextContent(dispatch);
    expect(dispatch.toLowerCase()).not.toContain("mismo día");
    // The checklist line reuses the same key rather than restating it.
    expect(screen.getByTestId("spec-checklist")).toHaveTextContent(dispatch);
  });
});

describe("ProductSpecs — the checklist", () => {
  it("claims third-party testing and a certificate on file only when substantiated", async () => {
    renderSpecs(buildProduct({}), "es");

    const list = screen.getByTestId("spec-checklist");
    expect(list).not.toHaveTextContent(esMessages.product.specs.checklist.thirdPartyTested);
    expect(list).not.toHaveTextContent(esMessages.product.specs.checklist.coaOnFile);
  });

  it("claims both once a batch with a certificate is on record", async () => {
    const product = buildProduct({
      variants: [
        buildVariant({
          batch: { lotCode: "LOT-7", purityPercent: 99.4, testMethod: "HPLC", hasCoa: true },
        }),
      ],
    });

    renderSpecs(product, "es");

    const list = screen.getByTestId("spec-checklist");
    expect(list).toHaveTextContent(esMessages.product.specs.checklist.thirdPartyTested);
    expect(list).toHaveTextContent(esMessages.product.specs.checklist.coaOnFile);
  });

  it("shows the free-shipping line only with a threshold from the API, never a hard-coded one", async () => {
    renderSpecs(buildProduct({}), "es");
    expect(screen.queryByTestId("spec-free-shipping")).not.toBeInTheDocument();
  });

  it("formats the API's threshold into the free-shipping line", async () => {
    thresholdRef.current = { amount: 12000 as Money["amount"], currency: "EUR" };

    renderSpecs(buildProduct({}), "es");

    expect(screen.getByTestId("spec-free-shipping")).toHaveTextContent("120,00");
  });
});

describe("ProductSpecs — certificate of analysis link", () => {
  it("links to the API's STABLE redirect for the selected variant — never a signed URL", async () => {
    const product = buildProduct({
      slug: "bpc-157",
      variants: [
        buildVariant({
          id: VARIANT_A,
          batch: { lotCode: "LOT-A", purityPercent: 99.1, testMethod: "HPLC", hasCoa: true },
        }),
      ],
    });

    renderSpecs(product, "es");

    const link = screen.getByRole("link", { name: esMessages.product.specs.coaLink });
    const href = new URL(link.getAttribute("href") ?? "");
    expect(href.pathname).toBe("/v1/products/bpc-157/coa");
    expect(href.searchParams.get("variantId")).toBe(VARIANT_A);
    expect(href.searchParams.has("X-Amz-Signature")).toBe(false);
  });

  it("is hidden when the batch has no certificate", async () => {
    const product = buildProduct({
      variants: [
        buildVariant({ batch: { lotCode: "LOT-A", purityPercent: 99.1, testMethod: "HPLC" } }),
      ],
    });

    renderSpecs(product, "es");

    expect(
      screen.queryByRole("link", { name: esMessages.product.specs.coaLink }),
    ).not.toBeInTheDocument();
  });

  it("follows the selection: hidden for a variant without a certificate, shown for one with", async () => {
    const product = buildProduct({
      variants: [
        buildVariant({
          id: VARIANT_A,
          batch: { lotCode: "LOT-A", purityPercent: 99.1, testMethod: "HPLC", hasCoa: false },
        }),
        buildVariant({
          id: VARIANT_B,
          sku: "NX-B",
          batch: { lotCode: "LOT-B", purityPercent: 99.3, testMethod: "HPLC", hasCoa: true },
        }),
      ],
    });

    renderSpecs(product, "es");
    await userEvent.click(screen.getByRole("button", { name: `pick-${VARIANT_A}` }));
    expect(
      screen.queryByRole("link", { name: esMessages.product.specs.coaLink }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: `pick-${VARIANT_B}` }));
    const link = screen.getByRole("link", { name: esMessages.product.specs.coaLink });
    expect(new URL(link.getAttribute("href") ?? "").searchParams.get("variantId")).toBe(VARIANT_B);
  });
});
