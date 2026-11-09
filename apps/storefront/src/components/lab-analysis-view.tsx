import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { Locale } from "@nexum/contracts";

import { localizedPageRoute } from "@/components/localized-page-route";
import { Link } from "@/i18n/navigation";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { asArray } from "@/lib/messages";

const methodItemSchema = z.object({ strong: z.string(), rest: z.string() });

/**
 * "Peptide lab analysis" — answers the searches for peptide lab testing
 * (HPLC, LC-MS, who tests) and sends them on to the certificates register.
 */
async function LabAnalysisView({ locale }: { readonly locale: Locale }) {
  const t = await getTranslations({ locale, namespace: "labAnalysis" });
  const tGuides = await getTranslations({ locale, namespace: "guides" });
  const methods = asArray(methodItemSchema, t.raw("methods"));
  const run = asArray(z.string(), t.raw("run"));

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-3xl px-6 py-20">
        <header className="mb-10">
          <span className="text-xs uppercase tracking-wide text-muted">{t("eyebrow")}</span>
          <h1 className="mt-2 text-3xl font-semibold text-ink sm:text-4xl">{t("heading")}</h1>
          <p className="mt-4 text-muted">{t("intro")}</p>
        </header>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("methodsSection")}</h2>
          <ul className="space-y-3 text-sm text-muted">
            {methods.map((item) => (
              <li key={item.strong}>
                <strong className="text-ink">{item.strong}</strong> {item.rest}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("labSection")}</h2>
          <p className="text-sm text-muted">{t("lab")}</p>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("runSection")}</h2>
          <ul className="list-disc space-y-2 pl-6 text-sm text-muted">
            {run.map((row) => (
              <li key={row}>{row}</li>
            ))}
          </ul>
        </section>

        <p className="mt-10 text-sm text-muted">
          {t("cta.before")}
          <Link href="/coa" className="text-accent underline">
            {t("cta.link")}
          </Link>
          {t("cta.after")}
          <Link href="/faq" className="text-accent underline">
            {t("cta.faqLink")}
          </Link>
          {t("cta.faqAfter")}
        </p>
        <p className="mt-2 text-sm">
          <Link href={LOCALIZED_PAGES.readCoa[locale]} className="text-accent underline">
            {tGuides("readCoa.heading")}
          </Link>
          <span aria-hidden="true"> · </span>
          <Link href={LOCALIZED_PAGES.legit[locale]} className="text-accent underline">
            {t("legitLink")}
          </Link>
        </p>
      </section>
    </div>
  );
}

export function labAnalysisRoute(locale: Locale) {
  return localizedPageRoute({
    page: "labAnalysis",
    namespace: "labAnalysis",
    locale,
    absoluteTitle: false,
    render: async (pageLocale) => <LabAnalysisView locale={pageLocale} />,
  });
}
