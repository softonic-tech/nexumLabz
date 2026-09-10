import type { ReactNode } from "react";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { DashboardShell } from "@/components/shell/dashboard-shell";
import { getSession } from "@/lib/session/server";
import { isPrivileged } from "@nexum/session";

/**
 * The signed-in customer area.
 *
 * Middleware has already redirected anonymous visitors, so the null check here
 * is a SECOND line rather than the only one. It stays because middleware can be
 * bypassed by configuration (a matcher edit, a route moved outside the matched
 * set) and the failure mode of trusting it alone is rendering someone's order
 * history with no session at all. Defence in depth costs one branch.
 */
export default async function CustomerLayout({ children }: { readonly children: ReactNode }) {
  const session = await getSession();

  if (session === null) {
    // The ACTIVE locale, not a hardcoded one: sending an English user to the
    // Spanish sign-in page loses their language for the rest of the visit.
    redirect({ href: "/sign-in", locale: await getLocale() });

    // `redirect` is declared `() => never` and throws, so this is unreachable.
    // TypeScript only applies never-returning-call narrowing to identifiers
    // with an EXPLICIT type annotation, and next-intl's redirect is inferred
    // from `createNavigation(routing)` — so without this the compiler still
    // believes `session` may be null below. Returning null is preferable to a
    // non-null assertion, which the workspace bans outright.
    return null;
  }

  return (
    <DashboardShell area="account" email={session.email} showAdmin={isPrivileged(session)}>
      {children}
    </DashboardShell>
  );
}
