import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { CertificateCard } from "@/components/certificate-card";
import { fetchAllProducts } from "@/lib/api";
import { certificateViews } from "@/lib/catalog/certificates";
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
 * "Análisis COA" — every certificate of analysis the shop offers, one card
 * each. A certificate is a PRODUCT's (uploaded with its "show" switch on, see
 * `publicProductSchema.hasCoa`), so this is the catalogue filtered to products
 * that have one, in the catalogue's own manual order. A fetch failure is left
 * to the route's error boundary, as on the products page.
 */
export default async function CoaPage({ params }: CoaPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const t = await getTranslations({ locale, namespace: "coa" });

  const products = await fetchAllProducts({ sort: "manual", locale: activeLocale });
  const certificates = certificateViews(products, activeLocale);

  return (
    <section className="section wrap">
      <div className="sec-head reveal">
        <div className="sec-head__txt">
          <span className="eyebrow">{t("eyebrow")}</span>
          <h1 className="h2">{t("title")}</h1>
          <p className="lede">{t("lede")}</p>
        </div>
      </div>

      {certificates.length === 0 ? (
        <p className="lede">{t("empty")}</p>
      ) : (
        <div className="coa-grid reveal">
          {certificates.map((certificate) => (
            <CertificateCard key={certificate.slug} certificate={certificate} locale={activeLocale} />
          ))}
        </div>
      )}
    </section>
  );
}
