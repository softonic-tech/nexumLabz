import { describe, expect, it } from "vitest";

import { buildProduct } from "@/test/catalog-fixtures";
import { certificateView, certificateViews } from "./certificates";

const DETAILS = {
  sample: "BPC-157 10 mg",
  lotCode: "BPC10-001",
  purityPercent: 99.74,
  laboratory: "Janoshik",
  verificationKey: "JW6VRH2XBBNI",
};

describe("certificateView", () => {
  it("is null for a product whose certificate the shop does not offer", () => {
    expect(certificateView(buildProduct({ hasCoa: false }), "es")).toBeNull();
  });

  it("carries the certificate's details and the product's localized name", () => {
    const view = certificateView(
      buildProduct({ slug: "bpc-157", hasCoa: true, certificate: DETAILS }),
      "en",
    );

    expect(view).toEqual({
      slug: "bpc-157",
      productName: "Creatine Monohydrate",
      ...DETAILS,
    });
  });

  it("falls back to the product name for the sample, and to null for missing details", () => {
    const view = certificateView(buildProduct({ hasCoa: true }), "es");

    expect(view?.sample).toBe("Creatina Monohidrato");
    expect(view?.lotCode).toBeNull();
    expect(view?.purityPercent).toBeNull();
  });
});

describe("certificateViews", () => {
  it("keeps only offered certificates, in catalogue order", () => {
    const views = certificateViews(
      [
        buildProduct({ slug: "a", hasCoa: true }),
        buildProduct({ slug: "b", hasCoa: false }),
        buildProduct({ slug: "c", hasCoa: true }),
      ],
      "es",
    );

    expect(views.map((view) => view.slug)).toEqual(["a", "c"]);
  });
});
