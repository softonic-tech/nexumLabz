// @vitest-environment node
//
// NOT jsdom. `server.ts` throws at import time when `window` exists — that guard
// is the thing stopping SESSION_SECRET reaching a client bundle, so the test for
// it must run where the module is legal rather than weaken the guard.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeSession, type SessionPayload } from "@nexum/session";

import { readSessionFrom, sessionSecret } from "./server";

/**
 * The read half of the storefront session.
 *
 * `writeSession`/`clearSession` need Next's request-scoped cookie store and are
 * covered by the route-handler behaviour instead; `readSessionFrom` takes the
 * store as a parameter precisely so the decode rules ARE unit-testable.
 */

const SECRET = "storefront-test-secret-at-least-32-characters-long";

function payload(overrides: Partial<SessionPayload> = {}): SessionPayload {
  return {
    accessToken: "access-token",
    accessTokenExpiresAt: "2099-01-01T00:00:00.000Z",
    refreshToken: "refresh-token",
    refreshTokenExpiresAt: "2099-01-01T00:00:00.000Z",
    sessionId: "0f3b1f2e-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
    customerId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    email: "ana@example.test",
    firstName: "Ana",
    role: "CUSTOMER",
    emailVerified: true,
    twoFactorEnabled: false,
    ...overrides,
  };
}

function store(value: string | undefined) {
  return { get: () => (value === undefined ? undefined : { value }) };
}

describe("readSessionFrom", () => {
  it("round-trips a sealed session", async () => {
    const sealed = await encodeSession(payload(), SECRET);
    const session = await readSessionFrom(store(sealed), SECRET, "nexum_store_session");

    expect(session?.email).toBe("ana@example.test");
    expect(session?.firstName).toBe("Ana");
  });

  it("returns null when there is no cookie", async () => {
    expect(await readSessionFrom(store(undefined), SECRET, "nexum_store_session")).toBeNull();
  });

  it("returns null for a cookie sealed with a DIFFERENT secret", async () => {
    // The security property: a tampered or foreign cookie fails to decrypt
    // rather than decoding into an attacker-chosen principal.
    const sealed = await encodeSession(payload(), "another-secret-of-at-least-32-characters!!");
    expect(await readSessionFrom(store(sealed), SECRET, "nexum_store_session")).toBeNull();
  });

  it("returns null for a tampered cookie", async () => {
    const sealed = await encodeSession(payload(), SECRET);
    const tampered = `${sealed.slice(0, -2)}xy`;
    expect(await readSessionFrom(store(tampered), SECRET, "nexum_store_session")).toBeNull();
  });

  it("treats an EXPIRED refresh token as no session at all", async () => {
    // Returning it would let a caller attempt an API request certain to 401.
    const sealed = await encodeSession(
      payload({ refreshTokenExpiresAt: "2020-01-01T00:00:00.000Z" }),
      SECRET,
    );
    expect(await readSessionFrom(store(sealed), SECRET, "nexum_store_session")).toBeNull();
  });

  it("decodes a session sealed BEFORE firstName existed", async () => {
    // Backward compatibility is load-bearing: this schema is `.strict()` and runs
    // against cookies already in browsers. A required firstName would sign the
    // whole fleet out on deploy.
    const withoutName = { ...payload() };
    delete (withoutName as { firstName?: string | null }).firstName;
    const sealed = await encodeSession(withoutName as SessionPayload, SECRET);
    const session = await readSessionFrom(store(sealed), SECRET, "nexum_store_session");

    expect(session).not.toBeNull();
    expect(session?.firstName ?? null).toBeNull();
  });
});

describe("sessionSecret", () => {
  const original = process.env.SESSION_SECRET;
  beforeEach(() => {
    process.env.SESSION_SECRET = SECRET;
  });
  afterEach(() => {
    if (original === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = original;
  });

  it("returns the configured secret", () => {
    expect(sessionSecret()).toBe(SECRET);
  });

  it("THROWS on a missing secret rather than sealing with a weak one", () => {
    delete process.env.SESSION_SECRET;
    expect(() => sessionSecret()).toThrow(/SESSION_SECRET/);
  });

  it("THROWS on a secret shorter than 32 characters", () => {
    process.env.SESSION_SECRET = "too-short";
    expect(() => sessionSecret()).toThrow(/32/);
  });
});
