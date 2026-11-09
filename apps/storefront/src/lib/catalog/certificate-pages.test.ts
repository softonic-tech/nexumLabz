import { publicCertificateSchema } from "@nexum/contracts";
import { describe, expect, it } from "vitest";

import { findMoleculePage, moleculePages } from "./certificate-pages";

function certificate(id: string, lotCode: string | null, productSlug: string | null) {
  return publicCertificateSchema.parse({
    id,
    sample: "Sample",
    lotCode,
    purityPercent: 99.5,
    laboratory: "Janoshik",
    verificationKey: null,
    verificationUrl: null,
    fileType: "application/pdf",
    product:
      productSlug === null ? null : { slug: productSlug, translations: [{ locale: "es", name: productSlug }] },
  });
}

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";

describe("moleculePages", () => {
  it("groups certificates by product, one lot page each, addressed by lot code", () => {
    const pages = moleculePages([
      certificate(A, "RET15-001", "retatrutide"),
      certificate(B, "BPC10-001", "bpc-157"),
      certificate(C, "RET30-001", "retatrutide"),
    ]);
    expect(pages.map((page) => [page.productSlug, page.lots.map((lot) => lot.lotSlug)])).toEqual([
      ["retatrutide", ["ret15-001", "ret30-001"]],
      ["bpc-157", ["bpc10-001"]],
    ]);
  });

  it("leaves a certificate linked to no product on the register only", () => {
    expect(moleculePages([certificate(A, "X-1", null)])).toEqual([]);
  });

  it("uses the id for a missing or clashing lot code, so every address is distinct", () => {
    const page = findMoleculePage(
      [certificate(A, "LOT-1", "tb-500"), certificate(B, "lot 1", "tb-500"), certificate(D, null, "tb-500")],
      "tb-500",
    );
    expect(page?.lots.map((lot) => lot.lotSlug)).toEqual(["lot-1", B, D]);
  });
});
