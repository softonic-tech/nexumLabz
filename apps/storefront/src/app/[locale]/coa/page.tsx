import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { CertificateCard } from "@/components/certificate-card";
import { CertificateTable } from "@/components/certificate-table";
import { JsonLd, breadcrumbSchema } from "@/components/json-ld";
import { Link } from "@/i18n/navigation";
import { fetchAllProducts, fetchCertificates } from "@/lib/api";
import { certificateReportSchema, moleculePages } from "@/lib/catalog/certificate-pages";
import { certificateView } from "@/lib/catalog/certificates";
import { pickTranslation } from "@/lib/catalog/view";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { pageMetadata } from "@/lib/page-metadata";
import { absoluteUrl } from "@/lib/site";

export const revalidate = 60;

interface CoaPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: CoaPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "coa" });
  return pageMetadata({ locale, path: "/coa", title: t("title"), description: t("lede") });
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
  const pages = moleculePages(published);
  const compounds = pages.map((page) => ({
    slug: page.productSlug,
    name:
      certificates.find((view) => view.id === page.lots.at(0)?.certificate.id)?.productName ??
      page.productSlug,
  }));
  const laboratories = [
    ...new Set(certificates.flatMap((certificate) => (certificate.laboratory === null ? [] : [certificate.laboratory]))),
  ];
  const verifiable = certificates.some((certificate) => certificate.verificationUrl !== null);

  // THE REFERENCES WITH NO PUBLISHED REPORT, named rather than left out: a
  // register that lists only what was tested reads as "everything is tested".
  // Packs are not listed — a pack is analysed through its components. A catalog
  // that cannot be read hides the section, never the register.
  const reported = new Set(pages.map((page) => page.productSlug));
  const unreported = (await fetchAllProducts({ locale: activeLocale, kind: "SIMPLE" }).catch(() => []))
    .filter((product) => !reported.has(product.slug) && !product.hasCoa)
    .map((product) => pickTranslation(product, activeLocale)?.name ?? product.slug)
    .sort((a, b) => a.localeCompare(b, activeLocale));

  const reports = pages.flatMap((page) =>
    page.lots.map(({ lotSlug, certificate }) => {
      const view = certificateView(certificate, activeLocale);
      const productName = view.productName ?? page.productSlug;
      return certificateReportSchema({
        url: absoluteUrl(activeLocale, `/coa/${page.productSlug}/${lotSlug}`),
        name: t("lot.heading", { product: productName, lot: view.lotCode ?? view.sample }),
        productName,
        productUrl: absoluteUrl(activeLocale, `/products/${page.productSlug}`),
        certificate,
      });
    }),
  );

  return (
    <>
      <JsonLd
        data={breadcrumbSchema([
          { name: "Nexum Labs", url: absoluteUrl(activeLocale, "/") },
          { name: t("title"), url: absoluteUrl(activeLocale, "/coa") },
        ])}
      />
      {reports.length > 0 && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "ItemList",
            name: t("title"),
            numberOfItems: reports.length,
            itemListElement: reports.map((report, index) => ({
              "@type": "ListItem",
              position: index + 1,
              item: report,
            })),
          }}
        />
      )}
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

      {pages.length > 0 && (
        <section className="wrap reveal">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">{t("table.heading")}</h2>
          <CertificateTable pages={pages} locale={activeLocale} showCompound t={(key) => t(`table.${key}`)} />
        </section>
      )}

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

      {unreported.length > 0 && (
        <section className="wrap reveal pb-16">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">{t("unreported.heading")}</h2>
          <p className="mt-3 max-w-2xl text-sm text-muted">{t("unreported.intro")}</p>
          {/* No links to the product pages: this list says what is missing, it sells nothing. */}
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink">
            {unreported.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
