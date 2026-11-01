import { Link } from "@/i18n/navigation";

/**
 * The two Analytics views, as a segmented row: sales and visits BY SOURCE
 * (first-party, NX-20) and the framed Umami dashboard.
 *
 * Plain links, not a client tab widget: each view is its own route, so the
 * selection is the URL — it survives a reload and a shared link. Styled with
 * the same track/pill classes as `SegmentedControl`, which works on a query
 * param rather than a pathname and so cannot be reused as-is.
 */
export type AnalyticsTab = "sources" | "umami";

export interface AnalyticsTabsProps {
  readonly current: AnalyticsTab;
  readonly label: string;
  readonly sourcesLabel: string;
  readonly umamiLabel: string;
}

const BASE =
  "inline-flex min-h-[var(--control-h)] items-center justify-center whitespace-nowrap rounded-[var(--r-control)] px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:shadow-[0_0_0_4px_var(--focus-ring)]";
const SELECTED = "bg-[var(--bg-grouped-secondary)] text-[var(--label)] shadow-[var(--e-0)]";
const IDLE = "text-[var(--label-secondary)] hover:text-[var(--label)]";

export function AnalyticsTabs({ current, label, sourcesLabel, umamiLabel }: AnalyticsTabsProps) {
  const tabs: readonly { readonly id: AnalyticsTab; readonly href: string; readonly text: string }[] = [
    { id: "sources", href: "/admin/analytics/sources", text: sourcesLabel },
    { id: "umami", href: "/admin/analytics", text: umamiLabel },
  ];

  return (
    <nav
      aria-label={label}
      className="inline-flex gap-[2px] rounded-[calc(var(--r-control)+2px)] bg-[var(--fill-tertiary)] p-[2px]"
    >
      {tabs.map((tab) => {
        const selected = tab.id === current;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            className={`${BASE} ${selected ? SELECTED : IDLE}`}
            {...(selected ? { "aria-current": "page" as const } : {})}
          >
            {tab.text}
          </Link>
        );
      })}
    </nav>
  );
}
