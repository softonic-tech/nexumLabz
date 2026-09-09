import { z } from "zod";
import { customerSchema, type Customer } from "@nexum/contracts";
import { loginResultSchema, type LoginResult } from "@nexum/session";
import { apiRequest } from "./http";

/**
 * The API's auth endpoints, as called by the storefront's BFF route handlers.
 *
 * SERVER-SIDE ONLY. Every function here either receives or returns token
 * material, which is exactly what must not reach the browser. They are called
 * from `src/app/api/auth/**`, never from a component.
 *
 * The shapes come from `@nexum/session` rather than being redeclared, because
 * the dashboard's BFF parses the same responses and two copies of a token schema
 * is two things to keep in step.
 */

export interface LoginCredentials {
  readonly email: string;
  readonly password: string;
  readonly totpCode?: string | undefined;
  readonly recoveryCode?: string | undefined;
}

/**
 * Authenticate. Throws `ApiError` on failure so the caller can forward the
 * envelope verbatim — including the API's identical message for "no such
 * account" and "wrong password".
 */
export async function login(credentials: LoginCredentials): Promise<LoginResult> {
  const response = await apiRequest({
    method: "POST",
    path: "/auth/login",
    schema: loginResultSchema,
    body: credentials,
  });
  return response.data;
}

/**
 * Revoke server-side. Best-effort by contract: the caller clears the local
 * cookie regardless, because a user who clicked "sign out", saw an error and
 * walked away from a shared machine must not still be signed in.
 */
export async function logout(
  accessToken: string,
  body: { readonly refreshToken: string; readonly allDevices: boolean },
): Promise<void> {
  await apiRequest({
    method: "POST",
    path: "/auth/logout",
    // The body is discarded; only the status matters. `z.unknown()` keeps the
    // transport's "every response is parsed" invariant without asserting a shape
    // this caller does not read.
    schema: z.unknown(),
    body,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

/**
 * The signed-in customer, read fresh from the API.
 *
 * The sealed session caches an email for cheap rendering, but the NAME is read
 * from here so a customer who edits their profile in the dashboard sees the
 * change in the store without having to sign out and back in.
 */
export async function fetchCurrentCustomer(accessToken: string): Promise<Customer> {
  const response = await apiRequest({
    method: "GET",
    path: "/auth/me",
    schema: customerSchema,
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  return response.data;
}
