import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { SideNav } from "./side-nav";
import { SignOutButton } from "./sign-out-button";

/**
 * The signed-in frame: top bar, side navigation, content column.
 *
 * A SERVER component. The only client code it pulls in is the nav (needs
 * `usePathname`) and the sign-out button (needs an event handler) — so page
 * content, translations and the identity line cost the browser nothing.
 *
 * `showAdmin` is decided by the caller from a server-side role check, never
 * from a client-readable value.
 */

export interface DashboardShellProps {
  readonly children: ReactNode;
  readonly email: string;
  readonly showAdmin: boolean;
  /** Renders the "Administration" badge on admin pages. */
  readonly adminArea?: boolean;
}

export async function DashboardShell({
  children,
  email,
  showAdmin,
  adminArea = false,
}: DashboardShellProps) {
  const t = await getTranslations("common");

  return (
    <div className="shell">
      <header className="shell__top">
        <div className="shell__top-row">
          <Link className="shell__brand" href="/">
            {t("brand")}
          </Link>
          <span className="shell__badge">{adminArea ? t("adminArea") : t("accountArea")}</span>

          <div className="shell__spacer" />

          {/* The signed-in address, so a user on a shared machine can see at a
              glance which account they are in before acting on an order. */}
          <span className="shell__identity">{email}</span>
          <SignOutButton />
        </div>
      </header>

      <div className="shell__body">
        <SideNav showAdmin={showAdmin} />
        <main id="content">{children}</main>
      </div>
    </div>
  );
}
