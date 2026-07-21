import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/contact/route";

const request = (body: unknown, ip?: string) =>
  new NextRequest("http://localhost/api/contact", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      ...(ip === undefined ? {} : { "x-forwarded-for": ip }),
    },
  });

describe("/api/contact", () => {
  const fetchMock = vi.fn();
  beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); });
  afterEach(() => vi.unstubAllGlobals());

  it("400 when fields are missing", async () => {
    const res = await POST(request({ name: "X" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards valid submissions to the WP contact endpoint", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ sent: true }), { status: 200 }));
    const res = await POST(request({ name: "X", email: "x@y.com", message: "hello" }));
    expect(res.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://wp.test/wp-json/nexum/v1/contact");
  });

  it("502 when WP fails to send", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 502 }));
    const res = await POST(request({ name: "X", email: "x@y.com", message: "hello" }));
    expect(res.status).toBe(502);
  });

  it("502 when the request to WP throws", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    const res = await POST(request({ name: "X", email: "x@y.com", message: "hello" }));
    expect(res.status).toBe(502);
  });

  it("429s a single IP once it exceeds the per-window budget", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ sent: true }), { status: 200 }));
    const ip = "203.0.113.7";
    const body = { name: "X", email: "x@y.com", message: "hello" };

    // The budget is 8 per window; the 9th from the same IP is throttled.
    let last = 200;
    for (let i = 0; i < 9; i += 1) {
      last = (await POST(request(body, ip))).status;
    }
    expect(last).toBe(429);
  });

  it("does not let one IP's flood throttle a different IP", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ sent: true }), { status: 200 }));
    const body = { name: "X", email: "x@y.com", message: "hello" };

    // Exhaust one IP...
    for (let i = 0; i < 9; i += 1) {
      await POST(request(body, "198.51.100.1"));
    }
    // ...a fresh IP is unaffected.
    const res = await POST(request(body, "198.51.100.2"));
    expect(res.status).toBe(200);
  });

  describe("Turnstile bot protection", () => {
    afterEach(() => {
      delete process.env.TURNSTILE_SECRET_KEY;
    });

    it("skips verification when no secret is configured (unchanged behaviour)", async () => {
      delete process.env.TURNSTILE_SECRET_KEY;
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ sent: true }), { status: 200 }));
      // Distinct IP so the throttle windows above cannot interfere.
      const res = await POST(request({ name: "X", email: "x@y.com", message: "hi" }, "192.0.2.10"));
      expect(res.status).toBe(200);
      // Only the WP call — no siteverify round trip.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("403s when the secret is set but no token is supplied", async () => {
      process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
      const res = await POST(request({ name: "X", email: "x@y.com", message: "hi" }, "192.0.2.11"));
      expect(res.status).toBe(403);
      // Rejected before any fetch — no siteverify, no WP.
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("forwards to WP when siteverify confirms a valid token", async () => {
      process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
      fetchMock.mockImplementation((url: string | URL) => {
        const href = String(url);
        if (href.includes("siteverify")) {
          return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ sent: true }), { status: 200 }));
      });
      const res = await POST(
        request({ name: "X", email: "x@y.com", message: "hi", turnstileToken: "tok" }, "192.0.2.12"),
      );
      expect(res.status).toBe(200);
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("siteverify"))).toBe(true);
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("nexum/v1/contact"))).toBe(true);
    });

    it("403s when siteverify rejects the token", async () => {
      process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 200 }));
      const res = await POST(
        request({ name: "X", email: "x@y.com", message: "hi", turnstileToken: "bad" }, "192.0.2.13"),
      );
      expect(res.status).toBe(403);
      // siteverify was called, but WP was never reached.
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("nexum/v1/contact"))).toBe(false);
    });
  });
});
