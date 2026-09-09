"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

/**
 * The dashboard's primary navigation.
 *
 * A client component ONLY because it needs `usePathname` to mark the current
 * page. `showAdmin` is passed as a prop from the server layout rather than
 * derived here from a session hook: the admin link set is then absent from the
 * HTML AND from the props of a customer's render, instead of being shipped and
 * hidden with CSS.
 *
 * To be clear about what that is and is not: hiding the links is tidiness, not
 * security. A customer who types an admin URL is stopped by middleware, by the
 * admin layout's server-side role assertion, and finally by the API's
 * RolesGuard. This just avoids showing people doors they cannot open.
 */

export interface SideNavProps {
  readonly showAdmin: boolean;
}

interface NavItem {
  readonly href: string;
  readonly labelKey: string;
}

const CUSTOMER_ITEMS: readonly NavItem[] = [
  { href: "/", labelKey: "overview" },
  { href: "/orders", labelKey: "orders" },
  { href: "/addresses", labelKey: "addresses" },
  { href: "/profile", labelKey: "profile" },
  { href: "/security", labelKey: "security" },
  { href: "/returns", labelKey: "returns" },
];

const ADMIN_ITEMS: readonly NavItem[] = [
  { href: "/admin/metrics", labelKey: "adminMetrics" },
  { href: "/admin/products", labelKey: "adminProducts" },
  { href: "/admin/discounts", labelKey: "adminDiscounts" },
  { href: "/admin/orders", labelKey: "adminOrders" },
  { href: "/admin/customers", labelKey: "adminCustomers" },
  { href: "/admin/inventory", labelKey: "adminInventory" },
  { href: "/admin/emails", labelKey: "adminEmails" },
  { href: "/admin/jobs", labelKey: "adminJobs" },
];

export function SideNav({ showAdmin }: SideNavProps) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const pathname = usePathname();

  /**
   * `/` matches only itself; everything else matches its subtree, so
   * `/orders/NX-2026-000123` still highlights "Orders". Without the exact-match
   * special case, `/` would be highlighted on every page.
   */
  function isCurrent(href: string): boolean {
    if (href === "/") {
      return pathname === "/";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function renderGroup(titleKey: string, items: readonly NavItem[]) {
    return (
      <div className="sidenav__group">
        <h2 className="sidenav__title">{t(titleKey)}</h2>
        {items.map((item) => (
          <Link
            key={item.href}
            className="sidenav__link"
            href={item.href}
            // The a11y signal and the styling hook are the same attribute
            // (see globals.css), so a highlighted link is always the one a
            // screen reader announces as current.
            {...(isCurrent(item.href) ? { "aria-current": "page" as const } : {})}
          >
            {t(item.labelKey)}
          </Link>
        ))}
      </div>
    );
  }

  return (
    <nav className="sidenav" aria-label={tc("primaryNav")}>
      {renderGroup("customerGroup", CUSTOMER_ITEMS)}
      {showAdmin ? renderGroup("adminGroup", ADMIN_ITEMS) : null}
    </nav>
  );
}
