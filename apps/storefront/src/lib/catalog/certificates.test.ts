import { publicCertificateSchema } from "@nexum/contracts";
import { describe, expect, it } from "vitest";

import { certificateView } from "./certificates";

function certificate(overrides: Record<string, unknown> = {}) {
  return publicCertificateSchema.parse({
    id: "11111111-1111-4111-8111-111111111111",
    sample: "BPC-157 10 mg",
    lotCode: "BPC10-001",
    purityPercent: 99.74,
    laboratory: "Janoshik",
    verificationKey: "JW6VRH2XBBNI",
    verificationUrl: "https://www.janoshik.com/verify/?key=JW6VRH2XBBNI",
    fileType: "application/pdf",
    product: {
      slug: "bpc-157",
      translations: [
        { locale: "es", name: "BPC-157 (es)" },
        { locale: "en", name: "BPC-157 (en)" },
      ],
    },
    ...overrides,
  });
}

describe("certificateView", () => {
  it("resolves the linked product's name for the locale, falling back to Spanish", () => {
    expect(certificateView(certificate(), "en").productName).toBe("BPC-157 (en)");
    expect(certificateView(certificate(), "fr").productName).toBe("BPC-157 (es)");
  });

  it("has no product line for an unlinked certificate", () => {
    expect(certificateView(certificate({ product: null }), "es").productName).toBeNull();
  });

  it("names the verification site from the link, without www", () => {
    expect(certificateView(certificate(), "es").verificationSite).toBe("janoshik.com");
    expect(certificateView(certificate({ verificationUrl: null }), "es").verificationSite).toBeNull();
  });
});
