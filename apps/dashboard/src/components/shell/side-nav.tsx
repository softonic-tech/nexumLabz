"use client";

import { useTranslations } from "next-intl";

import { Counter, type CounterTone } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { Link, usePathname } from "@/i18n/navigation";

import {
  isCurrentNavHref,
  navGroupsFor,
  type NavCounts,
  type NavCountTone,
  type NavGroup,
} from "./nav-items";

/**
 * The dashboard's primary navigation: a light, compact source list.
 *
 * WHAT THIS REPLACES. A flat column of underlined links whose group headings
 * were hidden below 860px, collapsing the whole thing into one chip row. Two of
 * the rows read "Pedidos" — a customer's own orders and every order in the shop
 * — and the heading was the only thing that told them apart, so at phone width
 * an operator was offered the same word twice with nothing to choose between
 * them. The headings therefore NEVER collapse here, at any width. (The phone
 * does not shrink this component at all: customers get a tab bar and operators
 * get this list as a sheet, both of which read the same `nav-items.ts`.)
 *
 * A CLIENT COMPONENT FOR EXACTLY ONE REASON: `usePathname`, to mark the current
 * page. Nothing else here holds state. `showAdmin` is therefore still a PROP
 * decided by a server-side role check rather than a client session hook — that
 * is what keeps the admin hrefs out of a customer's HTML instead of shipping
 * them and hiding them with CSS.
 *
 * THE SURFACE, NOT THE COLUMN. The nav paints a white surface and quiet edge
 * separator against the grouped canvas. Its 220px grid track and the decision
 * to render that track at all belong to `DashboardShell`, which reads the
 * sidebar-hidden cookie on the server.
 */

export interface SideNavProps {
  readonly showAdmin: boolean;
  /**
   * Problem and open-item counts, fetched and translated by the server
   * component that renders the shell. Omitted entirely — the common case — no
   * badge is drawn anywhere.
   */
  readonly counts?: NavCounts;
}

/**
 * `Counter` draws two tones: neutral for a queue length, danger for a problem.
 * The artboard draws a third — amber, `--warning-fill` on `--warning-text` — for
 * low stock, so `warning` renders as the problem capsule here rather than as
 * the grey one.
 *
 * That is the near neighbour, not a shrug: the primitive's own rule is "a queue
 * length is not an alarm", and stock running out IS a problem awaiting action
 * where a queue length is not. Rendering it grey would file it with "3 trabajos
 * en cola" and it would stop being read. When `Counter` grows a warning tone,
 * this one line changes and the vocabulary above it does not — which is the
 * reason the vocabulary keeps all three names today.
 */
const COUNTER_TONE: Readonly<Record<NavCountTone, CounterTone>> = {
  critical: "danger",
  warning: "danger",
  neutral: "neutral",
};

/**
 * 36px rows and 9px corners keep the dense desktop menu readable without
 * letting its nineteen destinations dominate the page. The operator sheet
 * uses larger touch rows on small screens.
 */
const NAV_CLASS =
  "sticky top-[var(--toolbar-h)] grid min-h-[calc(100dvh-var(--toolbar-h))] max-h-[calc(100dvh-var(--toolbar-h))] w-full content-start gap-5 self-start overflow-y-auto overscroll-contain border-r border-[var(--separator-weak)] bg-[var(--card)] px-3 py-5 text-[13px] text-[var(--label)]";

/**
 * A quiet border slot is reserved on every row so the active accent rail does
 * not shift labels. Hover stays neutral; the selected row gets the brand tint.
 */
const ROW_BASE =
  "group flex min-h-[36px] items-center gap-2.5 rounded-[9px] border-s-2 border-transparent px-2.5 text-[13px] font-medium no-underline transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:shadow-[0_0_0_4px_var(--focus-ring)]";
const ROW_SELECTED =
  "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]";
const ROW_IDLE = "text-[var(--label-secondary)] hover:bg-[var(--fill-tertiary)] hover:text-[var(--label)]";

export function SideNav({ showAdmin, counts = {} }: SideNavProps) {
  const t = useTranslations("nav");
  const tc = useTranslations("common");
  const pathname = usePathname();

  function renderGroup(group: NavGroup) {
    return (
      <div
        key={group.id}
        className={`grid gap-[3px] ${
          group.id === "adminGroup"
            ? "border-t border-[var(--separator-weak)] pt-4"
            : ""
        }`}
      >
        {/* A real heading, not a styled span: it is the only thing separating
            the two rows labelled "Pedidos", so it has to be reachable by
            heading navigation and not merely visible. */}
        <h2 className="mb-1 ms-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--label-secondary)]">
          {t(group.id)}
        </h2>

        {group.items.map((item) => {
          const current = isCurrentNavHref(pathname, item);
          const count = item.count === undefined ? undefined : counts[item.count];

          return (
            <Link
              key={item.id}
              href={item.href}
              className={`${ROW_BASE} ${current ? ROW_SELECTED : ROW_IDLE}`}
              // The a11y signal and the styling hook are the SAME attribute, so
              // a highlighted row is always the one a screen reader announces as
              // current. They must never diverge into a `selected` class that
              // says one thing and an aria attribute that says another.
              {...(current ? { "aria-current": "page" as const } : {})}
            >
              {/* The glyph repeats the label, so it stays hidden from the
                  accessibility tree and follows the row's interaction state. */}
              <Icon
                name={item.icon}
                className={
                  current
                    ? "text-[var(--accent-ink)]"
                    : "text-[var(--label-secondary)] group-hover:text-[var(--label)]"
                }
              />
              <span className="min-w-0 truncate">{t(item.id)}</span>
              {count === undefined ? null : (
                // `ms-auto` rather than a spacer: the counter is the only thing
                // that may sit on the trailing edge, and a long label should
                // truncate before it pushes the badge off the row.
                <Counter
                  count={count.value}
                  label={count.label}
                  tone={COUNTER_TONE[count.tone]}
                  density="compact"
                  className="ms-auto"
                />
              )}
            </Link>
          );
        })}
      </div>
    );
  }

  return (
    <nav aria-label={tc("primaryNav")} data-density="compact" className={NAV_CLASS}>
      {navGroupsFor(showAdmin).map(renderGroup)}
    </nav>
  );
}
