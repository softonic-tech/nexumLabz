import type { Metadata } from "next";
import { getImageProps } from "next/image";
import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { fetchCategories, fetchCertificates, fetchCurrentPromotion, fetchProducts } from "@/lib/api";
import { categoryName } from "@/lib/catalog/view";
import { asArray } from "@/lib/messages";
import { ProductGrid } from "@/components/product-grid";
import { PromoBanner } from "@/components/promo";
import { CertificateCard } from "@/components/certificate-card";
import { IconTelegram } from "@/components/icon-telegram";
import { FaqAccordion, faqEntrySchema } from "@/components/faq-accordion";
import { JsonLd, faqPageSchema } from "@/components/json-ld";
import { pageMetadata } from "@/lib/page-metadata";
import { certificateView } from "@/lib/catalog/certificates";
import { TELEGRAM_URL } from "@/lib/social";
import { FEATURED_PRODUCTS_COUNT, selectFeaturedProducts, selectHomeCategories } from "@/lib/home";

/**
 * THE HOME PAGE — the client's own layout (November 2026, roadmap NX-10),
 * drawn by hand and modelled on optima-labs.eu, top to bottom:
 *
 *   1. a full-width banner with live, translatable text and two buttons
 *   2. the trust strip, joined to the banner
 *   3. eight featured products, in the order set in the admin, no bundles
 *   4. the categories
 *   5. the certificates
 *   6. the Telegram community
 *   (7. the footer, from the layout)
 *
 * Every earlier section (vial rail, stats, comparison, reasons, steps, stacks,
 * blog teaser, FAQ, closing call to action) was dropped because the client's
 * layout does not have it. Git history has them if any is wanted back.
 */

export const revalidate = 60;

/** Enough for a carousel that has somewhere to scroll on a desktop. */
const FEATURED_CERTIFICATES_COUNT = 8;

interface HomePageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: HomePageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  // The layout's own default title and description, restated so the home page
  // also declares its canonical, its translations and a share card.
  return pageMetadata({
    locale,
    path: "/",
    title: t("title"),
    description: t("description"),
    absoluteTitle: true,
  });
}

/** The banner's two art-directed crops: the full scene on wide screens, the vials alone on phones. */
const BANNER_DESKTOP = { src: "/banner/hero-desktop.jpg", width: 1672, height: 941 } as const;
const BANNER_MOBILE = { src: "/banner/hero-mobile.jpg", width: 1072, height: 941 } as const;
/** Below this width the text sits above the image instead of on it. */
const BANNER_BREAKPOINT_PX = 900;

const TRUST_ICONS = [
  // Purity: a lab flask.
  <svg key="purity" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9 3v6l-5 8a2 2 0 0 0 1.7 3h12.6A2 2 0 0 0 20 17l-5-8V3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 3h8M7.5 14h9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>,
  // Fast shipping: a moving truck.
  <svg key="shipping" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3 7h11v8H3z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M14 10h4l3 3v2h-7z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <circle cx="7" cy="17" r="2" stroke="currentColor" strokeWidth="1.7" />
    <circle cx="17" cy="17" r="2" stroke="currentColor" strokeWidth="1.7" />
  </svg>,
  // Orders completed: a check in a badge.
  <svg key="orders" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3l2.4 1.8 3-.2.9 2.9 2.4 1.8-1 2.8 1 2.8-2.4 1.8-.9 2.9-3-.2L12 21l-2.4-1.8-3 .2-.9-2.9-2.4-1.8 1-2.8-1-2.8 2.4-1.8.9-2.9 3 .2z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="m8.8 12 2.2 2.2 4.3-4.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>,
  // Discreet shipping & tracking: a sealed parcel with a pin.
  <svg key="discreet" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>,
];

const EXPLAINER_ICONS = [
  // Identity: a fingerprint-like mass spectrum.
  <svg key="identity" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M4 20V10M8 20V6M12 20v-8M16 20V4M20 20v-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>,
  // Purity: a single clean peak.
  <svg key="purity" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3 19h18M5 19c3 0 4-14 7-14s4 14 7 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>,
  // Concentration: a dosed vial.
  <svg key="concentration" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M9 3h6M10 3v4l-3 3v9a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-9l-3-3V3" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M7 14h10" stroke="currentColor" strokeWidth="1.7" />
  </svg>,
];

const titledItemSchema = z.object({ title: z.string(), body: z.string() });

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "home" });
  const tc = await getTranslations({ locale, namespace: "coa" });

  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  // Allsettled: a section whose read fails disappears; the page still renders.
  const [catalogResult, categoriesResult, certificatesResult, promotionResult] = await Promise.allSettled([
    // "manual" is the order set in the admin (Products → Reorder); SIMPLE
    // keeps bundles out, as the client's sketch asks.
    fetchProducts({ sort: "manual", kind: "SIMPLE", limit: FEATURED_PRODUCTS_COUNT, locale: activeLocale }),
    fetchCategories({ locale: activeLocale }),
    fetchCertificates(),
    fetchCurrentPromotion(),
  ]);
  const promotion = promotionResult.status === "fulfilled" ? promotionResult.value : null;

  const featured = selectFeaturedProducts(
    catalogResult.status === "fulfilled" ? catalogResult.value.items : [],
  );
  const categories = selectHomeCategories(
    categoriesResult.status === "fulfilled" ? categoriesResult.value : [],
  );
  const certificates = (certificatesResult.status === "fulfilled" ? certificatesResult.value : [])
    .slice(0, FEATURED_CERTIFICATES_COUNT)
    .map((certificate) => certificateView(certificate, activeLocale));

  const trustItems = asArray(titledItemSchema, t.raw("trust"));
  const explainer = asArray(titledItemSchema, t.raw("certificatesExplainer"));
  const telegramPoints = asArray(z.string(), t.raw("telegramPoints"));
  const faqItems = asArray(faqEntrySchema, t.raw("faqItems"));

  // ART DIRECTION, not just responsive sizes: the phone crop is a different
  // picture (the vials alone), because the full scene's left half — where the
  // desktop text sits — is empty sky on a narrow screen.
  const bannerAlt = t("bannerImageAlt");
  const {
    props: { srcSet: desktopSrcSet },
  } = getImageProps({ ...BANNER_DESKTOP, alt: bannerAlt, sizes: "100vw", priority: true });
  const {
    props: { srcSet: mobileSrcSet, ...bannerImg },
  } = getImageProps({ ...BANNER_MOBILE, alt: bannerAlt, sizes: "100vw", priority: true });

  return (
    <>
      {/* ── 0. PROMOTION — first thing on the page while one runs (the client's
          "que lo vean nada más entrar"). Absent otherwise. */}
      {promotion !== null && <PromoBanner promotion={promotion} />}

      {/* ── 1. BANNER ─────────────────────────────────────────────────────────── */}
      <section className="hero-banner" aria-labelledby="home-banner-title" data-testid="home-banner">
        <picture className="hero-banner__media">
          <source media={`(min-width: ${BANNER_BREAKPOINT_PX}px)`} srcSet={desktopSrcSet} />
          <source media={`(max-width: ${BANNER_BREAKPOINT_PX - 1}px)`} srcSet={mobileSrcSet} />
          {/* eslint-disable-next-line @next/next/no-img-element -- art direction through getImageProps, which supplies src and srcSet */}
          <img {...bannerImg} alt={bannerAlt} className="hero-banner__img" />
        </picture>
        <div className="hero-banner__copy">
          <div className="wrap">
            <div className="hero-banner__text">
              <h1 id="home-banner-title" className="hero-banner__title">
                {t("bannerTitle")}
              </h1>
              <span className="hero-banner__rule" aria-hidden="true" />
              <p className="hero-banner__lede">{t("bannerLede")}</p>
              <p className="hero-banner__strong">{t("bannerStrong")}</p>
              <div className="hero-banner__ctas">
                <Link href="/products" className="btn btn--primary">
                  {t("ctaCatalog")}
                </Link>
                <Link href="/coa" className="btn btn--ghost hero-banner__ghost">
                  {t("ctaCertificates")}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 2. TRUST STRIP — joined to the banner ────────────────────────────── */}
      {trustItems.length > 0 && (
        <section className="trust-strip" aria-label={t("trustLabel")} data-testid="home-trust">
          <div className="wrap">
            <ul className="trust-strip__grid">
              {trustItems.map((item, i) => (
                <li key={item.title} className="trust-strip__item">
                  <span className="trust-strip__icon">{TRUST_ICONS[i] ?? TRUST_ICONS[0]}</span>
                  <span className="trust-strip__text">
                    <span className="trust-strip__title">{item.title}</span>
                    <span className="trust-strip__body">{item.body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* ── 3. FEATURED PRODUCTS ─────────────────────────────────────────────── */}
      {featured.length > 0 && (
        <section className="section wrap" data-testid="home-featured">
          <div className="sec-head reveal">
            <div className="sec-head__txt">
              <span className="eyebrow">{t("featuredEyebrow")}</span>
              <h2 className="h2">{t("featuredTitle")}</h2>
            </div>
          </div>
          <ProductGrid products={featured} showFilters={false} />
          <div className="home-actions">
            <Link href="/products" className="btn btn--primary">
              {t("featuredViewAll")} <span className="arw">→</span>
            </Link>
          </div>
        </section>
      )}

      {/* ── 4. CATEGORIES ────────────────────────────────────────────────────── */}
      {categories.length > 0 && (
        <section className="section section--tight wrap" data-testid="home-categories">
          <div className="sec-head reveal">
            <div className="sec-head__txt">
              <span className="eyebrow">{t("categoriesEyebrow")}</span>
              <h2 className="h2">{t("categoriesTitle")}</h2>
            </div>
          </div>
          <ul className="cat-tiles">
            {categories.map((category, i) => (
              <li key={category.slug}>
                <Link href={`/categories/${category.slug}`} className="cat-tile">
                  <span className="cat-tile__index" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="cat-tile__name">{categoryName(category, activeLocale)}</span>
                  <span className="cat-tile__count">
                    {t("categoryCount", { count: category.productCount })}
                  </span>
                  <span className="cat-tile__arrow" aria-hidden="true">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ── 5. CERTIFICATES ──────────────────────────────────────────────────── */}
      <section className="section wrap" data-testid="home-coa">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{tc("eyebrow")}</span>
            <h2 className="h2">{t("certificatesTitle")}</h2>
            <p className="lede">{t("certificatesLede")}</p>
          </div>
        </div>
        <ul className="coa-explainer">
          {explainer.map((item, i) => (
            <li key={item.title} className="coa-explainer__item">
              <span className="coa-explainer__icon">{EXPLAINER_ICONS[i] ?? EXPLAINER_ICONS[0]}</span>
              <span className="coa-explainer__title">{item.title}</span>
              <span className="coa-explainer__body">{item.body}</span>
            </li>
          ))}
        </ul>
        {certificates.length > 0 && (
          <div className="coa-rail" role="region" tabIndex={0} aria-label={t("certificatesRailLabel")}>
            {certificates.map((certificate) => (
              <div key={certificate.id} className="coa-rail__item">
                <CertificateCard certificate={certificate} locale={activeLocale} variant="compact" />
              </div>
            ))}
          </div>
        )}
        <div className="home-actions">
          <Link href="/coa" className="btn btn--ghost">
            {tc("viewAll")} <span className="arw">→</span>
          </Link>
        </div>
      </section>

      {/* ── 6. TELEGRAM COMMUNITY ────────────────────────────────────────────── */}
      <section className="section--tight wrap" data-testid="home-telegram">
        <div className="tg-join">
          <span className="tg-join__icon">
            <IconTelegram />
          </span>
          <div className="tg-join__copy">
            <h2 className="tg-join__title">{t("telegramTitle")}</h2>
            <p className="tg-join__body">{t("telegramBody")}</p>
            <ul className="tg-join__points">
              {telegramPoints.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
          <a className="btn btn--primary tg-join__cta" href={TELEGRAM_URL} target="_blank" rel="noreferrer">
            {t("telegramCta")}
          </a>
        </div>
      </section>

      {/* ── 7. FAQ ───────────────────────────────────────────────────────────────
          The client's own four questions (2026-11-03, modelled on
          optima-labs.eu). Deliberately WITHOUT a rating on the home page, as
          asked. */}
      {faqItems.length > 0 && (
        <section className="section wrap" data-testid="home-faq" aria-labelledby="home-faq-title">
          <JsonLd data={faqPageSchema(faqItems)} />
          <div className="home-faq">
            <h2 id="home-faq-title" className="h2 home-faq__title">
              {t("faqTitle")}
            </h2>
            <FaqAccordion entries={faqItems} />
          </div>
        </section>
      )}
    </>
  );
}
