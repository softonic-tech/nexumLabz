import { describe, expect, it } from "vitest";

import { certificateFileHref, certificatePreviewHref } from "./certificates";

const ID = "11111111-1111-4111-8111-111111111111";

describe("certificate links", () => {
  it("point at the PUBLIC API origin", () => {
    expect(certificatePreviewHref(ID)).toBe(`https://api.test/v1/certificates/${ID}/preview`);
    expect(certificateFileHref(ID)).toBe(`https://api.test/v1/certificates/${ID}/file`);
    expect(certificateFileHref(ID, { download: true })).toBe(
      `https://api.test/v1/certificates/${ID}/file?download=1`,
    );
  });
});
