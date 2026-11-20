import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CertificateCard } from "@/components/certificate-card";
import { JsonLd, breadcrumbSchema } from "@/components/json-ld";
import { Link } from "@/i18n/navigation";
import { certificatePageParams, resolveMoleculePage } from "@/lib/catalog/certificate-page-data";
import { certificateReportSchema } from "@/lib/catalog/certificate-pages";
import { certificateView } from "@/lib/catalog/certificates";
import { formatPurity } from "@/lib/catalog/view";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { pageMetadata } from "@/lib/page-metadata";
import { absoluteUrl } from "@/lib/site";

export const revalidate = 60;

interface LotPageProps {
  params: Promise<{ locale: string; product: string; lot: string }>;
}

export async function generateStaticParams() {
  return (await certificatePageParams()).filter((params) => params.lot !== undefined);
}

async function resolveLot(params: LotPageProps["params"]) {
  const { locale, product, lot } = await params;
  const resolved = await resolveMoleculePage(locale, product);
  const match = resolved?.page.lots.find((entry) => entry.lotSlug === lot);
  if (resolved === undefined || match === undefined) return undefined;
  return {
    locale,
    resolved,
    lotSlug: match.lotSlug,
    certificate: match.certificate,
    view: certificateView(match.certificate, resolved.locale),
  };
}

export async function generateMetadata({ params }: LotPageProps): Promise<Metadata> {
  const found = await resolveLot(params);
  if (found === undefined) return {};
  const { resolved, view, lotSlug } = found;
  const t = await getTranslations({ locale: resolved.locale, namespace: "coa.lot" });
  const values = {
    product: resolved.productName,
    lot: view.lotCode ?? view.sample,
    purity: view.purityPercent === null ? "" : formatPurity(view.purityPercent, resolved.locale),
    lab: view.laboratory ?? "",
  };
  return pageMetadata({
    locale: resolved.locale,
    path: `/coa/${resolved.page.productSlug}/${lotSlug}`,
    title: t(view.purityPercent === null ? "metaTitle" : "metaTitleWithPurity", values),
    description: t(view.laboratory === null ? "metaDescription" : "metaDescriptionWithLab", values),
  });
}

/**
 * One lot's certificate of analysis — measured purity, laboratory, a link to
 * verify the report on the laboratory's own site, and the document itself.
 */
export default async function LotPage({ params }: LotPageProps) {
  const found = await resolveLot(params);
  if (found === undefined) notFound();
  setRequestLocale(found.locale);

  const { resolved, view } = found;
  const t = await getTranslations({ locale: resolved.locale, namespace: "coa" });
  const lot = view.lotCode ?? view.sample;
  const moleculeUrl = absoluteUrl(resolved.locale, `/coa/${resolved.page.productSlug}`);
  const url = `${moleculeUrl}/${found.lotSlug}`;

  return (
    <>
      <JsonLd
        data={breadcrumbSchema([
          { name: "Nexum Labs", url: absoluteUrl(resolved.locale, "/") },
          { name: t("title"), url: absoluteUrl(resolved.locale, "/coa") },
          { name: resolved.productName, url: moleculeUrl },
          { name: lot, url },
        ])}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          ...certificateReportSchema({
            url,
            name: t("lot.heading", { product: resolved.productName, lot }),
            productName: resolved.productName,
            productUrl: absoluteUrl(resolved.locale, `/products/${resolved.page.productSlug}`),
            certificate: found.certificate,
          }),
        }}
      />
      <section className="wrap coa-hero">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <nav aria-label={t("title")} className="text-xs text-muted2">
              <Link href="/coa" className="hover:text-accent">
                {t("title")}
              </Link>
              <span aria-hidden="true"> / </span>
              <Link href={`/coa/${resolved.page.productSlug}`} className="hover:text-accent">
                {resolved.productName}
              </Link>
              <span aria-hidden="true"> / </span>
              <span>{lot}</span>
            </nav>
            <h1 className="h2">{t("lot.heading", { product: resolved.productName, lot })}</h1>
            <p className="lede">
              {view.purityPercent === null
                ? t("lot.ledeNoPurity", { product: resolved.productName, lot })
                : t("lot.lede", {
                    product: resolved.productName,
                    lot,
                    purity: formatPurity(view.purityPercent, resolved.locale),
                  })}
            </p>
          </div>
        </div>
      </section>

      <section className="wrap coa-register">
        <div className="coa-list reveal">
          <CertificateCard certificate={view} locale={resolved.locale} />
        </div>
        <p className="reveal mt-6 text-sm">
          <Link href={`/products/${resolved.page.productSlug}`} className="text-accent hover:underline">
            {t("molecule.buyLink", { product: resolved.productName })}
          </Link>
          <span aria-hidden="true"> · </span>
          <Link href={`/coa/${resolved.page.productSlug}`} className="text-accent hover:underline">
            {t("lot.allLots", { product: resolved.productName })}
          </Link>
          <span aria-hidden="true"> · </span>
          <Link href={LOCALIZED_PAGES.labAnalysis[resolved.locale]} className="text-accent hover:underline">
            {t("howWeTest")}
          </Link>
        </p>
      </section>
    </>
  );
}
