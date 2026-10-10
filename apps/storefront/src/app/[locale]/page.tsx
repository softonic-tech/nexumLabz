import Image from "next/image";
import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { CategoryListItem, PublicBlogPostSummary, PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { fetchBlogPosts, fetchCategories, fetchCertificates, fetchProducts } from "@/lib/api";
import {
  categoryName,
  mediaAlt,
  pickLocaleText,
  primaryMedia,
  productName,
  productPrice,
} from "@/lib/catalog/view";
import { asArray } from "@/lib/messages";
import { Vial } from "@/components/home/vial";
import { BestSellersCarousel } from "@/components/home/best-sellers-carousel";
import { VialRail } from "@/components/home/vial-rail";
import { HomeFaq } from "@/components/home/home-faq";
import { CertificateCard } from "@/components/certificate-card";
import { certificateView } from "@/lib/catalog/certificates";
import { BlogCarousel } from "@/components/blog/blog-carousel";
import { blogCategoryLabels } from "@/components/blog/category-labels";

export const revalidate = 60;

/** The API's `limit` ceiling. The home page derives every section from one read. */
const CATALOG_PAGE_SIZE = 100;

/** How many products the "best sellers" rail shows. */
const BEST_SELLERS_COUNT = 8;

/** How many cards the vial rail shows before it is doubled for the CSS loop. */
const VIAL_RAIL_COUNT = 16;

/** How many posts the "latest posts" section shows — four columns on a desktop. */
const LATEST_POSTS_COUNT = 4;

/** How many certificates the home quality section previews — one row on a desktop. */
const FEATURED_CERTIFICATES_COUNT = 3;

/** The category slug that marks a product as a stack/bundle. */
const BUNDLES_CATEGORY_SLUG = "bundles";

interface HomePageProps {
  params: Promise<{ locale: string }>;
}

// ── SVG icons (inline, tiny) ──────────────────────────────────────────────────
const IconX = () => (
  <svg viewBox="0 0 24 24" fill="none">
    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
const IconCheck = () => (
  <svg viewBox="0 0 24 24" fill="none">
    <path
      d="M5 12l5 5L19 7"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// Reason icons indexed by position (0–5)
const REASON_ICONS = [
  // 01 — effective doses (flask/beaker)
  <svg key="r1" viewBox="0 0 24 24" fill="none">
    <path
      d="M9 3v6l-5 8a2 2 0 001.7 3h12.6A2 2 0 0020 17l-5-8V3"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M8 3h8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>,
  // 02 — third-party testing (doc + check)
  <svg key="r2" viewBox="0 0 24 24" fill="none">
    <path d="M6 3h9l3 3v15H6z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path
      d="M14 3v4h4M9 13l2 2 4-4"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>,
  // 03 — quality manufacturing (shield + check)
  <svg key="r3" viewBox="0 0 24 24" fill="none">
    <path
      d="M12 3l8 3v5c0 4.5-3 8.3-8 10-5-1.7-8-5.5-8-10V6z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <path
      d="M9 12l2 2 4-4"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>,
  // 04 — fast EU shipping (truck)
  <svg key="r4" viewBox="0 0 24 24" fill="none">
    <path d="M3 7h11v8H3z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path
      d="M14 10h4l3 3v2h-7z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <circle cx="7" cy="17" r="2" stroke="currentColor" strokeWidth="1.7" />
    <circle cx="17" cy="17" r="2" stroke="currentColor" strokeWidth="1.7" />
  </svg>,
  // 05 — transparent labels (globe)
  <svg key="r5" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
    <path
      d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18"
      stroke="currentColor"
      strokeWidth="1.7"
    />
  </svg>,
  // 06 — broad catalog (layers)
  <svg key="r6" viewBox="0 0 24 24" fill="none">
    <path
      d="M4 7l8-4 8 4-8 4-8-4z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <path
      d="M4 12l8 4 8-4M4 17l8 4 8-4"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  </svg>,
];

const TONES = ["clear", "amber", "copper"] as const;

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "home" });
  const tf = await getTranslations({ locale, namespace: "faq" });
  const tb = await getTranslations({ locale, namespace: "blog" });
  const tc = await getTranslations({ locale, namespace: "coa" });

  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  // `allSettled`, not `all`: the previous version wrapped one `Promise.all` in a
  // single try/catch, so a category outage also emptied the product rails. These
  // two reads fail independently and are allowed to.
  // `best_selling` is a REAL ranking: the API aggregates units sold over PAID
  // order lines (`apps/api/src/modules/catalog/product-query.ts`), so a section
  // headed "Best sellers" is a claim the store can substantiate — which EU
  // consumer law expects of a ranking claim. A store with no orders yet gets a
  // deterministic zero-unit ordering rather than an error.
  //
  // The blog read joins the same `allSettled`: a blog outage hides the "latest
  // posts" section and nothing else. `locale` FILTERS here (decision D8c), so
  // `/en` never shows a card for a Spanish-only post.
  const [catalogResult, categoriesResult, postsResult, certificatesResult] = await Promise.allSettled([
    fetchProducts({ sort: "best_selling", limit: CATALOG_PAGE_SIZE, locale: activeLocale }),
    fetchCategories({ locale: activeLocale }),
    fetchBlogPosts({ locale: activeLocale, limit: LATEST_POSTS_COUNT }),
    fetchCertificates(),
  ]);

  const latestPosts: readonly PublicBlogPostSummary[] =
    postsResult.status === "fulfilled" ? postsResult.value.items : [];

  // Copied out of the `readonly` page envelope: the rails below are React props,
  // and requiring mutability of a caller is not a constraint a list renderer earns.
  const catalog: PublicProduct[] =
    catalogResult.status === "fulfilled" ? [...catalogResult.value.items] : [];

  // Categories come from `GET /v1/categories` now rather than being scraped out
  // of the product payload, so a category with no products in the first page no
  // longer disappears from the nav. Empty ones are still hidden — the contract
  // returns them deliberately and leaves the choice here.
  const categories: CategoryListItem[] = (
    categoriesResult.status === "fulfilled" ? categoriesResult.value : []
  ).filter((category) => category.productCount > 0);

  const bestSellers = catalog.slice(0, BEST_SELLERS_COUNT);

  // Bundles = pack products. Structural (product.kind), not a merchandising tag — a
  // newly-created pack appears here automatically, with no separate "remember to
  // tag it bundles" step an operator can forget.
  const bundles = catalog.filter((product) => product.kind === "PACK");

  // Vial rail — up to 16 products, doubled for seamless CSS loop
  const railProducts = catalog.slice(0, VIAL_RAIL_COUNT);

  // i18n arrays — each element is validated against its schema at runtime.
  const faqItems = asArray(
    z.object({ question: z.string(), answer: z.string() }),
    tf.raw("items"),
  );
  const statsItems = asArray(
    z.object({ num: z.string(), label: z.string() }),
    t.raw("stats"),
  );
  const whyItems = asArray(
    z.object({ num: z.string(), title: z.string(), body: z.string() }),
    t.raw("why"),
  );
  const stepsItems = asArray(
    z.object({ n: z.string(), title: z.string(), body: z.string() }),
    t.raw("steps"),
  );
  const qualitySteps = asArray(
    z.object({ n: z.string(), title: z.string(), body: z.string() }),
    tc.raw("steps"),
  );
  // A teaser; the full set is one link away on /coa. A certificates outage
  // hides the cards and keeps the rest of the section, like the blog rail.
  const featuredCertificates = (
    certificatesResult.status === "fulfilled" ? certificatesResult.value : []
  )
    .slice(0, FEATURED_CERTIFICATES_COUNT)
    .map((certificate) => certificateView(certificate, activeLocale));
  const compareBad = asArray(z.string(), t.raw("compareBad"));
  const compareGood = asArray(z.string(), t.raw("compareGood"));
  const ctaChips = asArray(z.string(), t.raw("ctaChips"));

  return (
    <>
      {/* ── HERO ──────────────────────────────────────────────────────────────── */}
      <section className="hero wrap">
        <div className="hero__grid">
          <div className="hero__copy reveal">
            <div className="hero__pill">
              <span className="hero__pill-dot" />
              <span className="hero__pill-txt">{t("pill")}</span>
            </div>
            <h1 className="display">
              <span className="em">{t("heroTitleEm")}</span>
            </h1>
            <p className="lede">{t("heroLede")}</p>
            <div className="hero__cta">
              <Link href="/products" className="btn btn--primary">
                {t("ctaBrowse")} <span className="arw">→</span>
              </Link>
            </div>
            <div className="hero__ruo">
              <svg
                className="hero__ruo-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path d="M12 3 4.5 6.2v5.1c0 4.5 3.1 8.4 7.5 9.7 4.4-1.3 7.5-5.2 7.5-9.7V6.2L12 3Z" />
                <path d="m9.2 12.1 2 2 3.6-3.9" />
              </svg>
              <span className="ruo">{t("heroNote")}</span>
            </div>
          </div>

          <div className="hero__visual reveal">
            <Image
              src="/hero-image.png"
              alt={t("heroImageAlt")}
              fill
              priority
              sizes="(max-width: 1040px) 100vw, 50vw"
              className="object-cover"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3"
              style={{ background: "linear-gradient(to top, rgba(10,11,18,0.78), transparent)" }}
            />
            <div className="hero__tag">
              <span>{t("heroTag")}</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── CATEGORIES ────────────────────────────────────────────────────────── */}
      {categories.length > 0 && (
        <section className="wrap section--tight">
          <div className="cats__head reveal">
            <span>{t("browseLabel")}</span>
          </div>
          <div className="cats reveal">
            {categories.map((cat) => (
              <Link key={cat.slug} href={`/products?category=${cat.slug}`} className="chip">
                {categoryName(cat, activeLocale)}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── VIAL RAIL ─────────────────────────────────────────────────────────── */}
      <section className="wrap section--tight">
        <div className="restocked__head reveal">
          <div>
            <span className="eyebrow">{t("restockedEyebrow")}</span>
          </div>
          <Link href="/products" className="link-arrow">
            {t("allProductsLink")}
          </Link>
        </div>
        <VialRail products={railProducts} locale={activeLocale} />
      </section>

      {/* ── STATS ─────────────────────────────────────────────────────────────── */}
      {statsItems.length > 0 && (
        <section className="stats section--tight">
          <div className="wrap">
            <div className="stats__grid reveal">
              {statsItems.map((stat, i) => (
                <div key={stat.num} className={`stat${i === 0 ? " stat--lead" : ""}`}>
                  <span className="stat__num">
                    {stat.num.endsWith("+") ? (
                      <>
                        {stat.num.slice(0, -1)}
                        <span className="em">+</span>
                      </>
                    ) : (
                      stat.num
                    )}
                  </span>
                  <span className="stat__label">{stat.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── BEST SELLERS ──────────────────────────────────────────────────────── */}
      {bestSellers.length > 0 && (
        <section className="section wrap">
          <div className="sec-head reveal">
            <div className="sec-head__txt">
              <span className="eyebrow">{t("bestSellersEyebrow")}</span>
              <h2 className="h2">
                {t("bestSellersTitle")} <span className="em">{t("bestSellersTitleEm")}</span>
              </h2>
            </div>
          </div>
          <div className="reveal">
            <BestSellersCarousel
              products={bestSellers}
              badgeLabel={t("verified")}
              viewDetailsLabel={t("viewDetails")}
              previousLabel={t("carouselPrevious")}
              nextLabel={t("carouselNext")}
              locale={activeLocale}
            />
          </div>
          <div className="reveal" style={{ marginTop: "36px" }}>
            <Link href="/products" className="btn btn--ghost">
              {t("viewAll")} <span className="arw">→</span>
            </Link>
          </div>
        </section>
      )}

      {/* ── MANIFESTO / COMPARE ───────────────────────────────────────────────── */}
      <section className="manifesto section">
        <div className="wrap">
          <div className="manifesto__intro reveal">
            <span className="eyebrow" style={{ marginBottom: "18px" }}>
              {t("manifestoEyebrow")}
            </span>
            <h2 className="h2">
              {t("manifestoTitle")} <span className="em">{t("manifestoTitleEm")}</span>
            </h2>
            <p className="lede" style={{ marginTop: "20px" }}>
              {t("manifestoLede")}
            </p>
          </div>
          <div className="compare reveal">
            <div className="col col--bad">
              <span className="col__tag">{t("compareBadTag")}</span>
              <h3>{t("compareBadTitle")}</h3>
              <ul>
                {compareBad.map((item) => (
                  <li key={item}>
                    <span className="ic">
                      <IconX />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="col col--good">
              <span className="col__tag">{t("compareGoodTag")}</span>
              <h3>
                {t("compareGoodTitle")} <span className="em">{t("compareGoodTitleEm")}</span>
              </h3>
              <ul>
                {compareGood.map((item) => (
                  <li key={item}>
                    <span className="ic">
                      <IconCheck />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ── WHY NEXUM (6 reasons) ─────────────────────────────────────────────── */}
      <section className="section wrap">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{t("whyEyebrow")}</span>
            <h2 className="h2">
              {t("whyHeading")} <span className="em">{t("whyHeadingEm")}</span>
            </h2>
            <p className="lede">{t("whyLede")}</p>
          </div>
        </div>
        <div className="reasons reveal">
          {whyItems.map((item, i) => (
            <div key={item.num} className="reason">
              <div className="reason__ic">{REASON_ICONS[i] ?? REASON_ICONS[0]}</div>
              <span className="reason__num">{item.num}</span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── HOW IT WORKS (3 steps) ────────────────────────────────────────────── */}
      <section className="section wrap">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{t("howEyebrow")}</span>
            <h2 className="h2">
              {t("howTitle")} <span className="em">{t("howTitleEm")}</span>
            </h2>
          </div>
        </div>
        <div className="steps reveal">
          {stepsItems.map((step) => (
            <div key={step.n} className="step">
              <span className="step__n">{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── QUALITY CONTROL / CERTIFICATES OF ANALYSIS ───────────────────────── */}
      <section className="section wrap" data-testid="home-coa">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{tc("eyebrow")}</span>
            <h2 className="h2">{tc("title")}</h2>
            <p className="lede">{tc("lede")}</p>
          </div>
          <Link href="/coa" className="btn btn--ghost btn--sm">
            {tc("viewAll")} <span className="arw">→</span>
          </Link>
        </div>
        <div className="steps reveal">
          {qualitySteps.map((step) => (
            <div key={step.n} className="step">
              <span className="step__n">{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
        {featuredCertificates.length > 0 && (
          <div className="coa-grid coa-grid--home reveal">
            {featuredCertificates.map((certificate) => (
              <CertificateCard
                key={certificate.id}
                certificate={certificate}
                locale={activeLocale}
                variant="compact"
              />
            ))}
          </div>
        )}
      </section>

      {/* ── BUNDLES / STACKS ──────────────────────────────────────────────────── */}
      {bundles.length > 0 && (
        <section className="bundles section">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head__txt">
                <span className="eyebrow">{t("bundlesEyebrow")}</span>
                <h2 className="h2">
                  {t("bundlesHeading")} <span className="em">{t("bundlesTitleEm")}</span>
                </h2>
                <p className="lede">{t("bundlesLede")}</p>
              </div>
              <Link href="/bundles" className="link-arrow">
                {t("bundlesViewAll")}
              </Link>
            </div>
            <div className="stacks reveal">
              {bundles.map((bundle, bi) => {
                const bundleName = productName(bundle, activeLocale);
                const price = productPrice(bundle, activeLocale);
                const image = primaryMedia(bundle);
                // Code chips from non-bundles categories + name fallback
                const chips = bundle.categories
                  .filter((c) => c.slug !== BUNDLES_CATEGORY_SLUG)
                  .slice(0, 2)
                  .map((c) =>
                    (pickLocaleText(c.name, activeLocale) ?? c.slug).toUpperCase().slice(0, 8),
                  );
                if (chips.length < 3) chips.push(bundleName.slice(0, 6).toUpperCase());
                return (
                  <article key={bundle.id} className="stack">
                    <div className="stack__top">
                      <span className="stack__tag">{t("bundleTag")}</span>
                      <span className="stack__codes">
                        {chips.slice(0, 3).map((chip) => (
                          <span key={chip}>{chip}</span>
                        ))}
                      </span>
                    </div>
                    <h3>{bundleName}</h3>
                    {image ? (
                      // A real photo the operator uploaded for this pack, same
                      // resolution `ProductCard`/`VialRail`/`BestSellersCarousel`
                      // already use — this section was the one place in the
                      // storefront that never read `bundle.media` at all, so it
                      // showed the decorative placeholder even for a pack with a
                      // real photo.
                      <div className="stack__media">
                        <Image
                          src={image.url}
                          alt={mediaAlt(image, activeLocale, bundleName)}
                          fill
                          sizes="(min-width: 768px) 33vw, 90vw"
                          className="object-cover"
                        />
                      </div>
                    ) : (
                      <div className="stack__items">
                        {([0, 1, 2] as const).map((j) => (
                          <div key={j} className="stack__vial">
                            <Vial tone={TONES[(bi + j) % 3] ?? "clear"} />
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="stack__foot">
                      <span className="stack__price">{price ?? "—"}</span>
                      <Link href={`/products/${bundle.slug}`} className="stack__explore">
                        {t("bundleExplore")}
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ── LATEST POSTS (blog) ───────────────────────────────────────────────── */}
      {/* Hidden ENTIRELY when there is nothing published in this locale: an
          empty "latest posts" heading is worse than no section. */}
      {latestPosts.length > 0 && (
        <section className="section wrap" data-testid="home-blog">
          <div className="sec-head reveal">
            <div className="sec-head__txt">
              <span className="eyebrow">{tb("homeEyebrow")}</span>
              <h2 className="h2">
                {tb("homeTitle")} <span className="em">{tb("homeTitleEm")}</span>
              </h2>
              <p className="lede">{tb("homeLede")}</p>
            </div>
            <Link href="/blog" className="link-arrow">
              {tb("viewAll")} <span className="arw">→</span>
            </Link>
          </div>
          <div className="reveal">
            <BlogCarousel
              posts={latestPosts}
              locale={activeLocale}
              categoryLabels={blogCategoryLabels(tb)}
              label={tb("carouselLabel")}
            />
          </div>
        </section>
      )}

      {/* ── FAQ ───────────────────────────────────────────────────────────────── */}
      <section className="section wrap">
        <HomeFaq
          entries={faqItems}
          eyebrow={t("faqEyebrow")}
          title={t("faqTitle")}
          titleEm={t("faqTitleEm")}
          helpText={t("faqHelp")}
          ctaLabel={t("faqCta")}
        />
      </section>

      {/* ── FINAL CTA ─────────────────────────────────────────────────────────── */}
      <section className="wrap section--tight">
        <div className="cta-final reveal">
          <span className="cta-final__eyebrow">{t("ctaEyebrow")}</span>
          <h2>
            {t("ctaHeading")} <span className="em">{t("ctaHeadingEm")}</span>
          </h2>
          <p>{t("ctaBody")}</p>
          <div className="cta-final__btns">
            <Link href="/products" className="btn btn--primary">
              {t("ctaButton")} <span className="arw">→</span>
            </Link>
            <Link href="/bundles" className="btn btn--ghost-dark">
              {t("ctaSecondary")}
            </Link>
          </div>
          <div className="cta-final__chips">
            {ctaChips.map((chip) => (
              <span key={chip} className="cta-chip">
                <IconCheck />
                {chip}
              </span>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
