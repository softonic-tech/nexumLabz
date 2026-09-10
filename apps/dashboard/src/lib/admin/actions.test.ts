import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminHttpRequest, AdminHttpResponse } from "./http";
import { translateCopyReasonOf } from "./translate-copy";

/**
 * The translation server action, exercised through a fake transport.
 *
 * WHY THE MOCKS ARE WHERE THEY ARE. `actions.ts` is `"use server"`, so it is
 * reached in production as an HTTP endpoint and reaches the API through the
 * sealed session. Standing that up in a unit test would test Next, not this
 * action — so the two seams either side of it are replaced (the session-bound
 * client, and `revalidatePath`, which needs a request scope) and everything in
 * between is the real code, including both zod parses.
 *
 * WHAT IS WORTH ASSERTING HERE, given the API validates again: the requests
 * this action DOES NOT make. A metered vendor is charged per call, so "there
 * was nothing to translate" and "the caller asked for es → es" have to be
 * answered without a round trip, and that is invisible in the response.
 */

const calls: AdminHttpRequest[] = [];
let respond: (input: AdminHttpRequest) => AdminHttpResponse = () => ({
  status: 200,
  body: { translations: [] },
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("../api/client", () => ({ createServerApiClient: async () => ({}) }));
vi.mock("./http-adapter", () => ({
  createAdminHttp: () => ({
    async request(input: AdminHttpRequest): Promise<AdminHttpResponse> {
      calls.push(input);
      return respond(input);
    },
  }),
}));

const { translateProductCopyAction } = await import("./actions");

const ISO = "2026-07-20T10:00:00.000Z";

/** The platform's error envelope, as the API would actually send it. */
function envelope(code: string, reason: string, status: number): AdminHttpResponse {
  return {
    status,
    body: {
      error: {
        code,
        reason,
        // Server-authored English. Nothing in this bundle may render it.
        message: "DeepL rejected the request: quota exceeded for this billing period.",
        requestId: "req_translate_1",
        timestamp: ISO,
      },
    },
  };
}

beforeEach(() => {
  // Braced. An arrow body returning `calls.length = 0` would hand Vitest a
  // number, but the habit is what matters: a hook that RETURNS a function is
  // registered as a teardown. See the note in product-form.test.tsx.
  calls.length = 0;
  respond = () => ({ status: 200, body: { translations: [] } });
});

describe("translateProductCopyAction", () => {
  it("translates the fields that have text and returns the rest blank", async () => {
    respond = () => ({
      status: 200,
      body: {
        translations: [
          { key: "name", text: "BPC-157" },
          { key: "shortDescription", text: "Peptide" },
        ],
      },
    });

    const result = await translateProductCopyAction({
      from: "es",
      to: "en",
      copy: { name: "BPC-157", shortDescription: "Péptido", description: "" },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual({
      name: "BPC-157",
      shortDescription: "Peptide",
      // Not sent, so not translated, so blank — never the Spanish source text.
      description: "",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.path).toBe("/admin/translations");
    expect(calls[0]?.body).toEqual({
      source: "es",
      target: "en",
      texts: [
        { key: "name", text: "BPC-157" },
        { key: "shortDescription", text: "Péptido" },
      ],
    });
  });

  it("answers an empty source without spending a request", async () => {
    const result = await translateProductCopyAction({
      from: "es",
      to: "en",
      copy: { name: "", shortDescription: "   ", description: "" },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(translateCopyReasonOf(result.reason)).toBe("EMPTY_SOURCE");
    expect(calls).toHaveLength(0);
  });

  it("refuses a same-locale request without spending a request", async () => {
    const result = await translateProductCopyAction({
      from: "en",
      to: "en",
      copy: { name: "BPC-157", shortDescription: "", description: "" },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("VALIDATION_FAILED");
    expect(calls).toHaveLength(0);
  });

  it("refuses a body carrying a field nobody declared", async () => {
    const result = await translateProductCopyAction({
      from: "es",
      to: "en",
      copy: { name: "BPC-157", shortDescription: "", description: "" },
      saveImmediately: true,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("VALIDATION_FAILED");
    expect(calls).toHaveLength(0);
  });

  it("carries the envelope's reason out, and leaves the vendor's prose behind", async () => {
    respond = () => envelope("CONFLICT", "QUOTA_EXCEEDED", 409);

    const result = await translateProductCopyAction({
      from: "es",
      to: "en",
      copy: { name: "BPC-157", shortDescription: "", description: "" },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The coarse code cannot separate "no key" from "quota gone" from "vendor
    // down" — all three are CONFLICT. The reason is what the operator's sentence
    // is chosen by.
    expect(result.code).toBe("CONFLICT");
    expect(translateCopyReasonOf(result.reason)).toBe("QUOTA_EXCEEDED");
  });

  it("keeps a reason it does not recognise off the operator's screen", async () => {
    respond = () => envelope("CONFLICT", "VENDOR_ON_FIRE", 409);

    const result = await translateProductCopyAction({
      from: "es",
      to: "en",
      copy: { name: "BPC-157", shortDescription: "", description: "" },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    // `null` sends the caller to the coarse code's sentence, which is exactly
    // what a dashboard older than its API should do.
    expect(translateCopyReasonOf(result.reason)).toBeNull();
  });

  it("does not degrade an unreadable response into empty copy", async () => {
    // A 200 whose body is not the contract's shape. Writing blanks over the
    // other locale's copy would be the destructive answer.
    respond = () => ({ status: 200, body: { translated: "yes" } });

    const result = await translateProductCopyAction({
      from: "es",
      to: "en",
      copy: { name: "BPC-157", shortDescription: "", description: "" },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("UNPARSEABLE_RESPONSE");
  });
});
