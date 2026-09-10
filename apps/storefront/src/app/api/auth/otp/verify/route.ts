import { NextResponse, type NextRequest } from "next/server";
import { verifyLoginCodeSchema, type Customer } from "@nexum/contracts";
import { verifyLoginCode } from "@/lib/api/auth";
import { csrfFailure, parseBody, toErrorResponse } from "@/lib/bff/route";
import { writeSession } from "@/lib/session/server";

/**
 * `POST /api/auth/otp/verify` — the browser-facing half of emailed-code sign-in.
 *
 * THE FIFTH ROUTE HANDLER IN THIS APP, AND THE BAR FOR BEING ONE IS NARROW: it
 * handles TOKEN MATERIAL. `POST /v1/auth/login-code/verify` returns the same
 * discriminated union as `/v1/auth/login`, token pair included, and that pair's
 * contract says it must never be forwarded to a browser. So this leg is
 * proxied and its sibling — `login-code/request` — deliberately is NOT: that one
 * carries no tokens, so it fails the bar. The asymmetry is the design, not an
 * oversight.
 *
 * It is NOT about throttling, whatever the contact form's comment says about
 * its own route: the auth endpoints carry no socket-keyed guard at all
 * (`AuthRateLimitGuard` is provided and installed nowhere), and the request
 * leg's budget is keyed on the email in the body. See `lib/api/auth.ts`.
 *
 * THE ONE RULE FOR THIS FILE, shared with `auth/login/route.ts`: the token pair
 * must not appear in the response body. It goes into the sealed cookie and
 * nowhere else. A token in this JSON is a token in the browser's memory, then in
 * a client-side error report, then in an XSS payload.
 *
 * THE BODY SCHEMA IS THE CONTRACT'S OWN, not a restatement. `/auth/login`
 * restates its shape because sign-in must NOT apply the password POLICY schema;
 * there is no such nuance here — `verifyLoginCodeSchema` is `.strict()` and
 * already says exactly what this endpoint accepts, so parsing through it means
 * the two cannot drift.
 */

/** No tokens, by construction. */
type VerifyResponseBody =
  | { readonly requiresTwoFactor: true }
  | { readonly requiresTwoFactor: false; readonly customer: Customer };

export async function POST(request: NextRequest): Promise<NextResponse> {
  const csrf = csrfFailure(request);
  if (csrf !== null) {
    return csrf;
  }

  const body = await parseBody(request, verifyLoginCodeSchema);
  if (!body.ok) {
    return body.response;
  }

  try {
    const result = await verifyLoginCode(body.data);

    if (result.requiresTwoFactor) {
      // No session and no cookie on this leg: a mailed code alone is not
      // authentication once a second factor is enrolled. The API does not
      // consume the code here either, so the client answers the challenge by
      // re-posting the same one — there is no server-side memory to rely on.
      return NextResponse.json<VerifyResponseBody>({ requiresTwoFactor: true }, { status: 200 });
    }

    const { customer, tokens } = result;

    await writeSession({
      accessToken: tokens.accessToken,
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      refreshToken: tokens.refreshToken,
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
      sessionId: tokens.sessionId,
      customerId: customer.id,
      email: customer.email,
      firstName: customer.firstName,
      role: customer.role,
      emailVerified: customer.emailVerifiedAt !== null,
      twoFactorEnabled: customer.twoFactorEnabled,
    });

    return NextResponse.json<VerifyResponseBody>(
      { requiresTwoFactor: false, customer },
      { status: 200 },
    );
  } catch (cause) {
    // The envelope is forwarded verbatim, INCLUDING the API's single identical
    // rejection for a bad code, an expired code, an exhausted code and an
    // unknown account. The client branches on the closed `code` and renders one
    // sentence for all four.
    return toErrorResponse(cause);
  }
}
