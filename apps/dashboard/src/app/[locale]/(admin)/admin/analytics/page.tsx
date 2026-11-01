import { getTranslations } from "next-intl/server";

import { AnalyticsTabs } from "@/components/admin/analytics-tabs";
import { PageTemplate } from "@/components/shell/page-template";
import { Notice } from "@/components/ui/notice";
import { serverEnv } from "@/lib/env";

/**
 * "Analítica" — the storefront's Umami dashboard inside the admin panel.
 *
 * Umami's read-only share page is framed as-is (Umami Cloud allows framing:
 * `frame-ancestors *`), so staff see every view Umami offers — visitors,
 * pages, referrers, countries, devices and the shop events the storefront
 * sends — without a second login. The share URL is configuration
 * (`UMAMI_SHARE_URL`); until it is set the page says how to get one.
 *
 * Its sibling view, "by source" (`./sources`, NX-20), is the first-party
 * sales-and-visits report; the tabs in the header switch between the two.
 */
export default async function AdminAnalyticsPage() {
  const t = await getTranslations("admin.analytics");
  const shareUrl = serverEnv().UMAMI_SHARE_URL;

  return (
    <PageTemplate
      width="admin"
      title={t("title")}
      description={t("description")}
      actions={
        <AnalyticsTabs
          current="umami"
          label={t("tabsLabel")}
          sourcesLabel={t("tabSources")}
          umamiLabel={t("tabUmami")}
        />
      }
    >
      {shareUrl === undefined ? (
        <Notice tone="warning">{t("notConfigured")}</Notice>
      ) : (
        <div className="grid gap-3">
          <div className="flex justify-end">
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[13px] font-medium text-[var(--accent-ink)] hover:underline"
            >
              {t("openInUmami")} ↗
            </a>
          </div>
          <iframe
            title={t("frameTitle")}
            src={shareUrl}
            className="h-[calc(100vh-12rem)] min-h-[640px] w-full rounded-[var(--r-card)] border border-[var(--separator-weak)] bg-[var(--bg-base)]"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        </div>
      )}
    </PageTemplate>
  );
}
