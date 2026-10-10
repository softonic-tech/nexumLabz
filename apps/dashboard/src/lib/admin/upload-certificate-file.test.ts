import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACCEPTED_CERTIFICATE_TYPES,
  MAX_CERTIFICATE_BYTES,
  uploadCertificateFile,
} from "./upload-certificate-file";

/**
 * Mirrors `upload-batch-coa.test.ts`: the ORDER (bytes stored before the key
 * is recorded) is the property worth pinning, plus the widened type check.
 */

function deps(attach = vi.fn().mockResolvedValue({ ok: true, data: { id: "c1" } })) {
  const requestUpload = vi.fn().mockResolvedValue({
    ok: true,
    data: { uploadUrl: "https://storage.test/put", objectKey: "certificates/c1/k.png" },
  });
  return { requestUpload, attach };
}

const file = (bytes = 512, type = "image/png") =>
  new File([new Uint8Array(bytes)], "report", { type });

const failure = {
  ok: false as const,
  code: "INTERNAL_ERROR" as const,
  reason: null,
  message: "boom",
};

describe("uploadCertificateFile", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts exactly the contract's four types", () => {
    expect(ACCEPTED_CERTIFICATE_TYPES).toBe("application/pdf,image/png,image/jpeg,image/webp");
  });

  it.each(["application/pdf", "image/png", "image/jpeg", "image/webp"])(
    "uploads a %s, passing its type to the presign, the PUT and the attach",
    async (type) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 200 })));
      const d = deps();

      const outcome = await uploadCertificateFile(d, file(512, type));

      expect(outcome).toEqual({ ok: true });
      expect(d.requestUpload).toHaveBeenCalledWith({ contentType: type, sizeBytes: 512 });
      const [, init] = vi.mocked(globalThis.fetch).mock.calls[0] as [string, RequestInit];
      expect(new Headers(init.headers).get("content-type")).toBe(type);
      expect(new Headers(init.headers).get("authorization")).toBeNull();
      expect(d.attach).toHaveBeenCalledWith({
        objectKey: "certificates/c1/k.png",
        contentType: type,
      });
    },
  );

  it("stores the bytes BEFORE recording the attach", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 200 })));
    const d = deps();
    await uploadCertificateFile(d, file());

    const put = vi.mocked(globalThis.fetch).mock.invocationCallOrder[0] ?? 0;
    const attach = d.attach.mock.invocationCallOrder[0] ?? 0;
    expect(put).toBeLessThan(attach);
  });

  it("refuses an unsupported type without any request", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const d = deps();

    const outcome = await uploadCertificateFile(d, file(512, "image/gif"));

    expect(outcome).toEqual({ ok: false, reason: "unsupportedType" });
    expect(d.requestUpload).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("refuses a file over 10 MB without any request", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const d = deps();

    const outcome = await uploadCertificateFile(d, file(MAX_CERTIFICATE_BYTES + 1));

    expect(outcome).toEqual({ ok: false, reason: "tooLarge" });
    expect(d.requestUpload).not.toHaveBeenCalled();
  });

  it("reports a failed presign", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const d = deps();
    d.requestUpload.mockResolvedValue(failure);

    expect(await uploadCertificateFile(d, file())).toEqual({ ok: false, reason: "signFailed" });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("does not attach when the PUT fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403 })));
    const d = deps();

    expect(await uploadCertificateFile(d, file())).toEqual({ ok: false, reason: "uploadFailed" });
    expect(d.attach).not.toHaveBeenCalled();
  });

  it("reports a failed attach", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 200 })));
    const d = deps(vi.fn().mockResolvedValue(failure));

    expect(await uploadCertificateFile(d, file())).toEqual({ ok: false, reason: "attachFailed" });
  });
});
