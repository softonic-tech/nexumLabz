import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Money } from "@nexum/contracts";

import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";
import { buildProduct, buildVariant } from "@/test/catalog-fixtures";

/**
 * The product spec block: PUREZA · FORMA · DESPACHO, the checklist, and the
 * optional certificate button.
 *
 * WHAT IS AT STAKE. Every line here is a claim to a consumer, and each one is
 * now a decision the client made explicitly (spec 2026-09-24 §9):
 *  - PUREZA is FIXED at "≥99% HPLC" on every product — never a per-lot figure,
 *    so a lot record on the variant must not change it;
 *  - DESPACHO is SAME DAY (decision D9), in the cell and the checklist;
 *  - the certificate is the PRODUCT's, shown only when the admin uploaded one
 *    AND switched it on (`hasCoa`), and its link never embeds an expiring
 *    signed URL.
 */

const { thresholdRef } = vi.hoisted(() => ({
  thresholdRef: { current: null as Money | null },
}));

vi.mock("@/lib/cart/use-free-shipping-threshold", () => ({
  useFreeShippingThreshold: () => thresholdRef.current,
}));

// The in-page viewer's bytes and PDF.js, at their module boundaries: this
// suite only proves the button opens the viewer for THIS product; the viewer
// has its own suite.
const { fetchPdf } = vi.hoisted(() => ({
  fetchPdf: vi.fn(() => new Promise<Uint8Array>(() => undefined)),
}));
vi.mock("@/lib/api/coa", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/coa")>()),
  fetchCoaPdf: fetchPdf,
}));

import { ProductSpecs } from "./product-specs";

const LOCALES = [
  { locale: "es", messages: esMessages },
  { locale: "en", messages: enMessages },
] as const;

function renderSpecs(product: ReturnType<typeof buildProduct>, locale: "es" | "en" = "es") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "es" ? esMessages : enMessages}>
      <ProductSpecs product={product} locale={locale} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  thresholdRef.current = null;
});

describe.each(LOCALES)("ProductSpecs — the three cells ($locale)", ({ locale, messages }) => {
  it("states the FIXED purity claim, ≥99% HPLC", () => {
    renderSpecs(buildProduct({}), locale);

    expect(screen.getByText(messages.product.specs.purity)).toBeInTheDocument();
    expect(screen.getByTestId("spec-purity")).toHaveTextContent("≥99% HPLC");
  });

  it("keeps the fixed claim even when a variant carries a lot with another figure", () => {
    const product = buildProduct({
      variants: [
        buildVariant({ batch: { lotCode: "LOT-7", purityPercent: 98.5, testMethod: "LC-MS" } }),
      ],
    });

    renderSpecs(product, locale);

    expect(screen.getByTestId("spec-purity")).toHaveTextContent("≥99% HPLC");
    expect(screen.getByTestId("product-specs")).not.toHaveTextContent("98");
    expect(screen.getByTestId("product-specs")).not.toHaveTextContent("LC-MS");
    // No lot line any more: it substantiated a per-lot claim that is gone.
    expect(screen.getByTestId("product-specs")).not.toHaveTextContent("LOT-7");
  });

  it("states same-day dispatch in the cell AND the checklist", () => {
    renderSpecs(buildProduct({}), locale);

    expect(screen.getByTestId("spec-dispatch")).toHaveTextContent(messages.product.specs.dispatch);
    expect(screen.getByTestId("spec-checklist")).toHaveTextContent(
      messages.product.specs.checklist.sameDayDispatch,
    );
  });
});

describe("ProductSpecs — the copy the client asked for", () => {
  it("reads 'El mismo día' / 'Envío el mismo día' in es", () => {
    renderSpecs(buildProduct({}), "es");

    expect(screen.getByTestId("spec-dispatch")).toHaveTextContent("El mismo día");
    expect(screen.getByTestId("spec-checklist")).toHaveTextContent("Envío el mismo día");
    expect(screen.getByTestId("product-specs")).not.toHaveTextContent("hábil");
  });

  it("reads 'Same day' / 'Same-day dispatch' in en", () => {
    renderSpecs(buildProduct({}), "en");

    expect(screen.getByTestId("spec-dispatch")).toHaveTextContent("Same day");
    expect(screen.getByTestId("spec-checklist")).toHaveTextContent("Same-day dispatch");
    expect(screen.getByTestId("product-specs")).not.toHaveTextContent("business day");
  });

  it("renders the translated form label in both locales", () => {
    const product = buildProduct({ form: "SOLUTION" });

    const { unmount } = renderSpecs(product, "es");
    expect(screen.getByTestId("spec-form")).toHaveTextContent("Solución");
    unmount();

    renderSpecs(product, "en");
    expect(screen.getByTestId("spec-form")).toHaveTextContent("Solution");
  });

  it("defaults the form to lyophilized, the contract default", () => {
    renderSpecs(buildProduct({}), "es");

    expect(screen.getByTestId("spec-form")).toHaveTextContent("Liofilizado");
  });
});

describe.each(LOCALES)("ProductSpecs — the checklist ($locale)", ({ locale, messages }) => {
  it("always claims third-party testing, and a certificate on file only with hasCoa", () => {
    renderSpecs(buildProduct({}), locale);

    const list = screen.getByTestId("spec-checklist");
    expect(list).toHaveTextContent(messages.product.specs.checklist.thirdPartyTested);
    expect(list).not.toHaveTextContent(messages.product.specs.checklist.coaOnFile);
  });

  it("claims the certificate on file once the product offers one", () => {
    renderSpecs(buildProduct({ hasCoa: true }), locale);

    expect(screen.getByTestId("spec-checklist")).toHaveTextContent(
      messages.product.specs.checklist.coaOnFile,
    );
  });

  it("shows the free-shipping line only with a threshold from the API", () => {
    renderSpecs(buildProduct({}), locale);
    expect(screen.queryByTestId("spec-free-shipping")).not.toBeInTheDocument();
  });
});

describe("ProductSpecs — free shipping", () => {
  it("formats the API's threshold into the line", () => {
    thresholdRef.current = { amount: 12000 as Money["amount"], currency: "EUR" };

    renderSpecs(buildProduct({}), "es");

    expect(screen.getByTestId("spec-free-shipping")).toHaveTextContent("120,00");
  });
});

describe.each(LOCALES)("ProductSpecs — certificate button ($locale)", ({ locale, messages }) => {
  it("links to the API's STABLE product-level redirect — never a signed URL", () => {
    renderSpecs(buildProduct({ slug: "bpc-157", hasCoa: true }), locale);

    const link = screen.getByRole("link", { name: messages.product.specs.coaLink });
    const href = new URL(link.getAttribute("href") ?? "");
    expect(href.pathname).toBe("/v1/products/bpc-157/coa");
    expect(href.search).toBe("");
    expect(link).toHaveAttribute("target", "_blank");
    // The small document icon beside the label, decorative only.
    expect(link.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });

  it("opens the in-page viewer, named for the product, instead of navigating", async () => {
    renderSpecs(
      buildProduct({
        slug: "bpc-157",
        hasCoa: true,
        translations: [
          { locale: "es", name: "BPC-157 5 mg", shortDescription: "", description: "" },
          { locale: "en", name: "BPC-157 5 mg", shortDescription: "", description: "" },
        ],
      }),
      locale,
    );
    const user = userEvent.setup();

    const link = screen.getByRole("link", { name: messages.product.specs.coaLink });
    expect(link).toHaveAttribute("aria-haspopup", "dialog");
    await user.click(link);

    const title = messages.product.specs.coaViewer.title.replace("{product}", "BPC-157 5 mg");
    expect(await screen.findByRole("dialog", { name: title })).toBeInTheDocument();
    expect(fetchPdf).toHaveBeenCalledWith("https://api.test/v1/products/bpc-157/coa/file", expect.any(AbortSignal));
  });

  it("is absent when the product offers no certificate (missing or hidden)", () => {
    renderSpecs(buildProduct({ hasCoa: false }), locale);

    expect(
      screen.queryByRole("link", { name: messages.product.specs.coaLink }),
    ).not.toBeInTheDocument();
  });
});
