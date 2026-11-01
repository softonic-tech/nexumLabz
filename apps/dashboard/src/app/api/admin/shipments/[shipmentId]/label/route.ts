import { NextResponse, type NextRequest } from "next/server";
import { idSchema, localeSchema } from "@nexum/contracts";
import { z } from "zod";
import { DEFAULT_STOREFRONT_LOCALE, localePathname } from "@nexum/i18n";

import { apiBaseUrl } from "@/lib/api/client";
import { createAdminRawHttp, labelDownloadUrl } from "@/lib/admin/fulfilment-api";
import { AdminApiError } from "@/lib/admin/http";
import { getSession } from "@/lib/session/server";

/**
 * `GET /api/admin/shipments/:shipmentId/label?order=NX-…&locale=es`
 *
 * "Descargar etiqueta" is a PLAIN LINK (`target="_blank"`) to this handler,
 * which asks the API for the label with the bearer from the sealed session and
 * passes its 302 on to the browser — straight to a short-lived signed URL on
 * the private bucket. A link rather than a server action because an action's
 * answer arrives after an `await`, and a new tab opened then is a popup the
 * browser blocks.
 *
 * NO TOKEN MATERIAL LEAVES: the browser receives only the signed object URL,
 * scoped to one PDF and a few minutes. GET, and no CSRF pair, on purpose — it
 * changes nothing, and the most a forged cross-site navigation achieves is to
 * show a staff member a label they may already see. Authorisation is the
 * API's (STAFF/ADMIN, re-read from the session row on every request).
 *
 * On failure it returns the operator to the order with `?labelError=<code>`,
 * which the page renders from the message catalogue — never the API's English.
 */

const querySchema = z.object({
  order: z.string().regex(/^NX-\d{4}-\d{6}$/),
  locale: localeSchema.catch(DEFAULT_STOREFRONT_LOCALE),
});

function orderPage(request: NextRequest, locale: string, orderNumber: string, error: string): URL {
  // `as-needed` locale prefix, from the one shared rule: the default locale
  // lives at the root, every other one under its prefix.
  const parsed = localeSchema.catch(DEFAULT_STOREFRONT_LOCALE).parse(locale);
  const url = new URL(localePathname(parsed, `/admin/orders/${orderNumber}`), request.nextUrl.origin);
  url.searchParams.set("labelError", error);
  return url;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ shipmentId: string }> },
): Promise<NextResponse> {
  const { shipmentId: rawId } = await context.params;
  const shipmentId = idSchema.safeParse(rawId);
  const query = querySchema.safeParse({
    order: request.nextUrl.searchParams.get("order"),
    locale: request.nextUrl.searchParams.get("locale") ?? DEFAULT_STOREFRONT_LOCALE,
  });
  if (!shipmentId.success || !query.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_FAILED", message: "Invalid label request." } },
      { status: 400 },
    );
  }

  const session = await getSession();
  try {
    const url = await labelDownloadUrl(
      createAdminRawHttp(apiBaseUrl(), session?.accessToken ?? null),
      shipmentId.data,
    );
    const response = NextResponse.redirect(url, 302);
    response.headers.set("cache-control", "no-store");
    return response;
  } catch (cause) {
    const code =
      cause instanceof AdminApiError ? (cause.reason ?? cause.code) : "INTERNAL_ERROR";
    return NextResponse.redirect(orderPage(request, query.data.locale, query.data.order, code), 303);
  }
}
