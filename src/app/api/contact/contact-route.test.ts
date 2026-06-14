import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/contact/route";

const request = (body: unknown) =>
  new NextRequest("http://localhost/api/contact", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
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
});
