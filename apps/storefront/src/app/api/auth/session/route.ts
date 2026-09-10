import { NextResponse } from "next/server";
import type { StoreViewer } from "@/components/account-control";
import { getSession } from "@/lib/session/server";

/**
 * `GET /api/auth/session` — who the current visitor is, for the header.
 *
 * WHY THIS EXISTS AT ALL, given the layout could resolve the session itself and
 * used to. Every catalogue route is ISR (`export const revalidate = 60`), so its
 * HTML is rendered ONCE and served to everybody until it is purged. Anything
 * per-visitor that is baked into that render is wrong for every visitor who is
 * not the one it was rendered for.
 *
 * That produced the bug this endpoint fixes: `getSession()` returns null without
 * touching `cookies()` when `SESSION_SECRET` is absent, and the secret is absent
 * during `next build` because the Dockerfile passes only `NEXT_PUBLIC_*` as
 * build args. So Next saw no dynamic API in the layout, prerendered the route as
 * static, and froze an anonymous "Sign in" header into HTML that was then served
 * to signed-in customers forever.
 *
 * The alternative fix — reading `cookies()` unconditionally so the layout turns
 * dynamic — works, and costs the entire storefront its ISR: every catalogue page
 * would render per request and `storefront.revalidate`, the outbox topic built to
 * purge exactly these caches, would have nothing left to purge. Moving the
 * per-visitor fragment to the client keeps the page cacheable AND correct.
 *
 * IT ALSO CLOSES A LEAK RATHER THAN JUST A GLITCH. A shared full-route cache
 * holding per-user HTML is one cache-fill away from serving one customer's name
 * to strangers. With the identity fetched client-side the cached document is
 * user-neutral by construction, so that class of mistake cannot happen here.
 *
 * NO TOKENS, BY CONSTRUCTION — the same rule as `login/route.ts`. The sealed
 * cookie holds the access/refresh pair; this returns the display identity and
 * nothing else, because that is all a header can render.
 */

/** No tokens, by construction. */
interface SessionResponseBody {
  readonly viewer: StoreViewer | null;
  /**
   * Whether the session's cached `emailVerified` flag is set. `null` when there
   * is no session at all, which is a different answer from `false`.
   *
   * A SIBLING OF `viewer`, DELIBERATELY NOT A FIELD ON IT. `StoreViewer` is the
   * shape `AccountControl` renders — a label and an email — and widening it
   * would push a field into a pure display component that has no use for one.
   * Both readers parse this body with a NON-strict schema, so each sees only
   * what it asks for and neither breaks when the other's field is added.
   *
   * IT IS ADVISORY. The value is whatever was cached in the sealed cookie at the
   * last session write, so it goes stale after a verification until the next
   * sign-in or refresh. That is fine and is the reason it may only ever drive a
   * PROMPT: every real decision is made by the API from the database. Do not
   * build a gate on it — see `UnverifiedBanner`.
   */
  readonly emailVerified: boolean | null;
}

/**
 * Reading a cookie already forces this handler to run per request; the export is
 * here so that stays true if the body ever stops touching one, and so a reader
 * does not have to know that rule to trust the answer is not cached.
 */
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const session = await getSession();

  const viewer: StoreViewer | null =
    session === null
      ? null
      : { firstName: session.firstName ?? null, email: session.email };

  return NextResponse.json<SessionResponseBody>(
    { viewer, emailVerified: session === null ? null : session.emailVerified },
    {
      // Belt and braces against an intermediary caching an identity. The route is
      // already dynamic; this makes it un-storable by anything in between too.
      headers: { "cache-control": "no-store, private" },
    },
  );
}
