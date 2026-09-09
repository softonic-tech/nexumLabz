import { NextResponse, type NextRequest } from "next/server";
import type { ErrorCode } from "@nexum/contracts";
import { CSRF_HEADER_NAME, verifyCsrf } from "@nexum/session";
import { CSRF_COOKIE_NAME } from "../session/cookies";
import { ApiError, isApiError } from "../api/http";

/**
 * Shared plumbing for the storefront's auth BFF handlers.
 *
 * These are the ONLY routes in this app the browser posts to. Everything else —
 * cart, contact, shipping quotes — still goes straight to the API, deliberately:
 * the cart's `x-cart-token` round-trip and the API's per-socket throttle both
 * break if this app proxies them (every submission in the world would land in a
 * single rate-limit bucket).
 *
 * Responses reuse the platform error envelope so the browser has ONE error
 * parser whether the failure came from here or from the API.
 */

export interface EnvelopeBody {
  readonly error: {
    readonly code: ErrorCode;
    readonly message: string;
    readonly requestId: string;
    readonly timestamp: string;
    readonly reason?: string;
  };
}

export function errorResponse(
  status: number,
  code: ErrorCode,
  message: string,
): NextResponse<EnvelopeBody> {
  return NextResponse.json<EnvelopeBody>(
    { error: { code, message, requestId: "", timestamp: new Date().toISOString() } },
    { status },
  );
}

/**
 * Re-emits an API failure, preserving the parts the browser acts on: the closed
 * `code`, the `requestId` for support, and the domain `reason`.
 *
 * THE MESSAGE IS DIAGNOSTIC, NOT THE API'S OWN. `ApiError` composes its message
 * as "API request failed (401 UNAUTHENTICATED): ...", so the original text is
 * not recoverable here — and it does not need to be. Nothing renders it: the
 * sign-in form branches on `code` against the translated catalogue, exactly as
 * the rest of the storefront does. Note the API deliberately returns an
 * IDENTICAL message for "no such account" and "wrong password"; the client must
 * not reintroduce that distinction either.
 */
export function forwardApiError(error: ApiError): NextResponse<EnvelopeBody> {
  return NextResponse.json<EnvelopeBody>(
    {
      error: {
        code: error.code ?? "INTERNAL_ERROR",
        message: error.message,
        requestId: error.requestId ?? "",
        timestamp: new Date().toISOString(),
        ...(error.reason === null ? {} : { reason: error.reason }),
      },
    },
    { status: error.status },
  );
}

/** Turns any thrown value into an envelope, so a handler never leaks a stack. */
export function toErrorResponse(cause: unknown): NextResponse<EnvelopeBody> {
  if (isApiError(cause)) {
    return forwardApiError(cause);
  }
  return errorResponse(502, "INTERNAL_ERROR", "The authentication service is unavailable.");
}

/**
 * Double-submit CSRF check. Returns a response when the request must be
 * REFUSED, and null when it may proceed.
 *
 * The session cookie is SameSite=Lax, which already blocks the cross-site form
 * POST; this is the second layer, and the one that survives a browser
 * mishandling SameSite or a form smuggled through a same-site subdomain.
 */
export function csrfFailure(request: NextRequest): NextResponse<EnvelopeBody> | null {
  const cookieToken = request.cookies.get(CSRF_COOKIE_NAME)?.value;
  const headerToken = request.headers.get(CSRF_HEADER_NAME);
  if (verifyCsrf(cookieToken, headerToken)) {
    return null;
  }
  return errorResponse(403, "FORBIDDEN", "Invalid or missing CSRF token.");
}

export type ParsedBody<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly response: NextResponse<EnvelopeBody> };

/** Parses and validates a JSON body, answering with an envelope on failure. */
export async function parseBody<T>(
  request: NextRequest,
  schema: { safeParse(input: unknown): { success: boolean; data?: T } },
): Promise<ParsedBody<T>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "VALIDATION_FAILED", "The request body is not valid JSON."),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success || parsed.data === undefined) {
    return {
      ok: false,
      response: errorResponse(400, "VALIDATION_FAILED", "The request body is not valid."),
    };
  }
  return { ok: true, data: parsed.data };
}
