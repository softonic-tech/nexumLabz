import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { CertificateCard } from "@/components/certificate-card";
import { Link } from "@/i18n/navigation";
import { fetchCertificates } from "@/lib/api";
import { moleculePages } from "@/lib/catalog/certificate-pages";
import { certificateView } from "@/lib/catalog/certificates";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { localeAlternates } from "@/lib/site";

export const revalidate = 60;

interface CoaPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: CoaPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "coa" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const alternates = localeAlternates("/coa");
  return {
    title: t("title"),
    description: t("lede"),
    alternates: {
      ...(alternates[activeLocale] === undefined ? {} : { canonical: alternates[activeLocale] }),
      languages: alternates,
    },
  };
}

/**
 * "Análisis COA" — a register of every published certificate of analysis, in
 * the order staff set in the dashboard's Certificados section: a header with
 * the facts a buyer checks first (which laboratory, publicly verifiable), then
 * one wide row per certificate. A
 * fetch failure is left to the route's error boundary, as on the products page.
 */
export default async function CoaPage({ params }: CoaPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const t = await getTranslations({ locale, namespace: "coa" });
  const tGuides = await getTranslations({ locale: activeLocale, namespace: "guides" });

  const published = await fetchCertificates();
  const certificates = published.map((certificate) => certificateView(certificate, activeLocale));
  // One link per compound, to its own page of lots — the register itself is a
  // single long list, and these are the pages a "<compound> COA" search lands on.
  const compounds = moleculePages(published).map((page) => ({
    slug: page.productSlug,
    name:
      certificates.find((view) => view.id === page.lots.at(0)?.certificate.id)?.productName ??
      page.productSlug,
  }));
  const laboratories = [
    ...new Set(certificates.flatMap((certificate) => (certificate.laboratory === null ? [] : [certificate.laboratory]))),
  ];
  const verifiable = certificates.some((certificate) => certificate.verificationUrl !== null);

  return (
    <>
      <section className="wrap coa-hero">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{t("eyebrow")}</span>
            <h1 className="h2">{t("title")}</h1>
            <p className="lede">{t("lede")}</p>
          </div>
        </div>
        {certificates.length > 0 && (
          <ul className="coa-facts reveal" aria-label={t("factsLabel")}>
            {laboratories.length > 0 && (
              <li>{t("factLabs", { labs: laboratories.join(" · ") })}</li>
            )}
            {verifiable && <li>{t("factVerifiable")}</li>}
          </ul>
        )}
        {compounds.length > 0 && (
          <nav aria-label={t("byCompound")} className="reveal mt-6 text-sm">
            <span className="text-muted2">{t("byCompound")} </span>
            {compounds.map((compound, index) => (
              <span key={compound.slug}>
                {index > 0 && <span aria-hidden="true"> · </span>}
                <Link href={`/coa/${compound.slug}`} className="text-accent hover:underline">
                  {compound.name}
                </Link>
              </span>
            ))}
          </nav>
        )}
        <p className="reveal mt-3 text-sm">
          <Link href={LOCALIZED_PAGES.labAnalysis[activeLocale]} className="text-accent hover:underline">
            {t("howWeTest")}
          </Link>
          <span aria-hidden="true"> · </span>
          <Link href={LOCALIZED_PAGES.readCoa[activeLocale]} className="text-accent hover:underline">
            {tGuides("readCoa.heading")}
          </Link>
        </p>
      </section>

      <section className="wrap coa-register">
        {certificates.length === 0 ? (
          <p className="lede">{t("empty")}</p>
        ) : (
          <div className="coa-list reveal">
            {certificates.map((certificate) => (
              <CertificateCard key={certificate.id} certificate={certificate} locale={activeLocale} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
