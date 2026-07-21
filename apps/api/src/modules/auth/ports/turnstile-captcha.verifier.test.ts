import { createLogger } from "@nexum/observability";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TurnstileCaptchaVerifier } from "./turnstile-captcha.verifier";

/**
 * A real (silent) logger, not a mock — pino's Logger type is large and building
 * a typed fake would need a cast; `createLogger` hands back a genuine one.
 */
const logger = createLogger({ level: "silent", nodeEnv: "test", serviceName: "test" });

function verifier(): TurnstileCaptchaVerifier {
  return new TurnstileCaptchaVerifier({ secretKey: "test-secret", timeoutMs: 1_000 }, logger);
}

function siteverify(success: boolean, status = 200): Response {
  return new Response(JSON.stringify({ success }), { status });
}

/** Narrow a captured fetch init down to its URLSearchParams body, no cast. */
function bodyOf(init: unknown): URLSearchParams {
  if (
    typeof init === "object" &&
    init !== null &&
    "body" in init &&
    init.body instanceof URLSearchParams
  ) {
    return init.body;
  }
  throw new Error("fetch was not called with a URLSearchParams body");
}

describe("TurnstileCaptchaVerifier", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts a token Cloudflare confirms, sending the secret and response", async () => {
    fetchMock.mockResolvedValue(siteverify(true));

    await expect(verifier().verify("good-token", null)).resolves.toBe(true);

    const call = fetchMock.mock.calls[0];
    expect(call).toBeDefined();
    const url: unknown = call?.[0];
    expect(String(url)).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    const body = bodyOf(call?.[1]);
    expect(body.get("secret")).toBe("test-secret");
    expect(body.get("response")).toBe("good-token");
    expect(body.get("remoteip")).toBeNull();
  });

  it("rejects a token Cloudflare says is invalid", async () => {
    fetchMock.mockResolvedValue(siteverify(false));
    await expect(verifier().verify("forged-token", null)).resolves.toBe(false);
  });

  it("forwards the caller IP when one is supplied", async () => {
    fetchMock.mockResolvedValue(siteverify(true));
    await verifier().verify("good-token", "203.0.113.7");
    const body = bodyOf(fetchMock.mock.calls[0]?.[1]);
    expect(body.get("remoteip")).toBe("203.0.113.7");
  });

  it("short-circuits an empty token without calling Cloudflare", async () => {
    await expect(verifier().verify("   ", null)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails open on a transport error", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    await expect(verifier().verify("good-token", null)).resolves.toBe(true);
  });

  it("fails open on a non-2xx siteverify response", async () => {
    fetchMock.mockResolvedValue(siteverify(false, 503));
    await expect(verifier().verify("good-token", null)).resolves.toBe(true);
  });

  it("fails open when the siteverify body is not the expected shape", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    await expect(verifier().verify("good-token", null)).resolves.toBe(true);
  });
});
