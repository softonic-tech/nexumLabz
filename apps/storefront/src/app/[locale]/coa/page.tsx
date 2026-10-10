import type { Metadata } from "next";
import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { CertificateCard } from "@/components/certificate-card";
import { fetchCertificates } from "@/lib/api";
import { certificateView } from "@/lib/catalog/certificates";
import { asArray } from "@/lib/messages";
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
 * the facts a buyer checks first (how many lots, which laboratory, publicly
 * verifiable), one wide row per certificate, then how each lot is tested. A
 * fetch failure is left to the route's error boundary, as on the products page.
 */
export default async function CoaPage({ params }: CoaPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const t = await getTranslations({ locale, namespace: "coa" });

  const certificates = (await fetchCertificates()).map((certificate) =>
    certificateView(certificate, activeLocale),
  );
  const laboratories = [
    ...new Set(certificates.flatMap((certificate) => (certificate.laboratory === null ? [] : [certificate.laboratory]))),
  ];
  const verifiable = certificates.some((certificate) => certificate.verificationUrl !== null);
  const steps = asArray(z.object({ n: z.string(), title: z.string(), body: z.string() }), t.raw("steps"));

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
            <li>{t("factLots", { count: certificates.length })}</li>
            {laboratories.length > 0 && (
              <li>{t("factLabs", { labs: laboratories.join(" · ") })}</li>
            )}
            {verifiable && <li>{t("factVerifiable")}</li>}
          </ul>
        )}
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

      <section className="section wrap">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{t("howEyebrow")}</span>
            <h2 className="h2">{t("howTitle")}</h2>
          </div>
        </div>
        <div className="steps reveal">
          {steps.map((step) => (
            <div key={step.n} className="step">
              <span className="step__n">{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
