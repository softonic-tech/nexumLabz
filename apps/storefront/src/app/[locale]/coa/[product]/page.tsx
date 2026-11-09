import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CertificateCard } from "@/components/certificate-card";
import { Link } from "@/i18n/navigation";
import { certificatePageParams, resolveMoleculePage } from "@/lib/catalog/certificate-page-data";
import { certificateView } from "@/lib/catalog/certificates";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { localeAlternates } from "@/lib/site";

export const revalidate = 60;

interface MoleculePageProps {
  params: Promise<{ locale: string; product: string }>;
}

export async function generateStaticParams() {
  return (await certificatePageParams()).filter((params) => params.lot === undefined);
}

export async function generateMetadata({ params }: MoleculePageProps): Promise<Metadata> {
  const { locale, product } = await params;
  const resolved = await resolveMoleculePage(locale, product);
  if (resolved === undefined) return {};
  const t = await getTranslations({ locale: resolved.locale, namespace: "coa.molecule" });
  const alternates = localeAlternates(`/coa/${product}`);
  return {
    title: t("metaTitle", { product: resolved.productName }),
    description: t("metaDescription", {
      product: resolved.productName,
      count: resolved.page.lots.length,
    }),
    alternates: { canonical: alternates[resolved.locale], languages: alternates },
  };
}

/**
 * One compound's analyses — every published lot of, say, Retatrutide — for the
 * searches that pair a compound with "COA" or "lab test". Each lot links to its
 * own page; the product page links here.
 */
export default async function MoleculePage({ params }: MoleculePageProps) {
  const { locale, product } = await params;
  setRequestLocale(locale);
  const resolved = await resolveMoleculePage(locale, product);
  if (resolved === undefined) notFound();

  const { page, productName } = resolved;
  const t = await getTranslations({ locale: resolved.locale, namespace: "coa" });

  return (
    <>
      <section className="wrap coa-hero">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <nav aria-label={t("title")} className="text-xs text-muted2">
              <Link href="/coa" className="hover:text-accent">
                {t("title")}
              </Link>
              <span aria-hidden="true"> / </span>
              <span>{productName}</span>
            </nav>
            <h1 className="h2">{t("molecule.heading", { product: productName })}</h1>
            <p className="lede">{t("molecule.lede", { count: page.lots.length })}</p>
          </div>
        </div>
        <p className="reveal text-sm">
          <Link href={`/products/${page.productSlug}`} className="text-accent hover:underline">
            {t("molecule.buyLink", { product: productName })}
          </Link>
          <span aria-hidden="true"> · </span>
          <Link href={LOCALIZED_PAGES.labAnalysis[resolved.locale]} className="text-accent hover:underline">
            {t("howWeTest")}
          </Link>
        </p>
      </section>

      <section className="wrap coa-register">
        <div className="coa-list reveal">
          {page.lots.map(({ lotSlug, certificate }) => (
            <div key={certificate.id}>
              <CertificateCard certificate={certificateView(certificate, resolved.locale)} locale={resolved.locale} />
              <p className="mt-2 text-sm">
                <Link href={`/coa/${page.productSlug}/${lotSlug}`} className="text-accent hover:underline">
                  {t("molecule.lotLink", { lot: certificate.lotCode ?? certificate.sample })}
                </Link>
              </p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
