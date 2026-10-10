import { serverEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

interface RouteContext {
  readonly params: Promise<{ readonly orderNumber: string }>;
}

/** Proxy the signed receipt request through the dashboard's private API link. */
export async function GET(request: Request, { params }: RouteContext): Promise<Response> {
  const { orderNumber } = await params;
  if (!/^NX-\d{4}-\d{6}$/.test(orderNumber)) {
    return new Response("Receipt not found.", { status: 404 });
  }

  const token = new URL(request.url).searchParams.get("token");
  if (token === null || token.length === 0 || token.length > 2048) {
    return new Response("Receipt not found.", { status: 404 });
  }

  const apiBase = serverEnv().API_INTERNAL_URL.replace(/\/+$/, "");
  const upstream = await fetch(
    `${apiBase}/v1/invoices/${encodeURIComponent(orderNumber)}/download`,
    {
      method: "GET",
      headers: { "x-invoice-download-token": token },
      cache: "no-store",
      signal: request.signal,
    },
  );

  if (!upstream.ok || upstream.body === null) {
    return new Response("Receipt not found or the download link has expired.", {
      status: upstream.status === 429 ? 429 : 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const headers = new Headers({
    "Content-Type": "application/pdf",
    "Content-Disposition": upstream.headers.get("content-disposition") ?? `attachment; filename="${orderNumber}.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  const contentLength = upstream.headers.get("content-length");
  if (contentLength !== null) headers.set("Content-Length", contentLength);
  return new Response(upstream.body, { status: 200, headers });
}
