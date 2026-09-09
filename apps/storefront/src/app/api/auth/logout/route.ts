import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { logout } from "@/lib/api/auth";
import { csrfFailure, parseBody } from "@/lib/bff/route";
import { clearSession, getSession } from "@/lib/session/server";

/**
 * `POST /api/auth/logout`
 *
 * POST, not GET: an `<img src="/api/auth/logout">` on any page would otherwise
 * sign visitors out at will. Annoying rather than dangerous, but free to stop.
 *
 * THE COOKIE IS CLEARED UNCONDITIONALLY. If the API call fails — network
 * partition, restart, already-revoked session — the local session is destroyed
 * anyway. The alternative is someone who clicked "sign out", saw an error and
 * walked away from a machine that is still signed in. Server-side revocation is
 * the more important half, but it is also the half that can be retried later;
 * leaving a live cookie in a browser cannot be.
 */

const requestSchema = z.object({ allDevices: z.boolean().default(false) }).strict();

export async function POST(request: NextRequest): Promise<NextResponse> {
  const csrf = csrfFailure(request);
  if (csrf !== null) {
    return csrf;
  }

  const body = await parseBody(request, requestSchema);
  if (!body.ok) {
    return body.response;
  }

  const session = await getSession();

  if (session !== null) {
    try {
      await logout(session.accessToken, {
        refreshToken: session.refreshToken,
        allDevices: body.data.allDevices,
      });
    } catch {
      // Deliberately swallowed — see the note above on why local teardown
      // proceeds regardless of the API's answer.
    }
  }

  await clearSession();

  return NextResponse.json({ status: "signed-out" } as const, { status: 200 });
}
