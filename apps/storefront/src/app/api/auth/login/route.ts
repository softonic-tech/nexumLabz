import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { emailSchema, type Customer } from "@nexum/contracts";
import { login } from "@/lib/api/auth";
import { csrfFailure, parseBody, toErrorResponse } from "@/lib/bff/route";
import { writeSession } from "@/lib/session/server";

/**
 * `POST /api/auth/login` — the browser-facing half of storefront sign-in.
 *
 * THE ONE RULE FOR THIS FILE: the token pair the API returns must not appear in
 * the response body. It goes into the sealed cookie and nowhere else. A token in
 * this JSON is a token in the browser's memory, then in a client-side error
 * report, then in an XSS payload.
 */

const requestSchema = z
  .object({
    email: emailSchema,
    // Deliberately NOT the password POLICY schema. A minimum length applies when
    // CHOOSING a password; enforcing it at sign-in would reject a legacy
    // password and tell an attacker a short guess was structurally impossible
    // rather than merely wrong.
    password: z.string().min(1),
    totpCode: z.string().length(6).optional(),
    recoveryCode: z.string().min(1).max(64).optional(),
  })
  .strict();

/** No tokens, by construction. */
type LoginResponseBody =
  | { readonly requiresTwoFactor: true }
  | { readonly requiresTwoFactor: false; readonly customer: Customer };

export async function POST(request: NextRequest): Promise<NextResponse> {
  const csrf = csrfFailure(request);
  if (csrf !== null) {
    return csrf;
  }

  const body = await parseBody(request, requestSchema);
  if (!body.ok) {
    return body.response;
  }

  try {
    const result = await login(body.data);

    if (result.requiresTwoFactor) {
      // No session and no cookie on this leg: credentials alone are not
      // authentication once a second factor is enrolled.
      return NextResponse.json<LoginResponseBody>({ requiresTwoFactor: true }, { status: 200 });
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

    return NextResponse.json<LoginResponseBody>(
      { requiresTwoFactor: false, customer },
      { status: 200 },
    );
  } catch (cause) {
    return toErrorResponse(cause);
  }
}
