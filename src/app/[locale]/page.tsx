import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getProducts } from "@/lib/wp/store-api";
import { formatPrice } from "@/lib/pricing";
import { asArray } from "@/lib/messages";
import { Vial } from "@/components/home/vial";
import { BestSellersCarousel } from "@/components/home/best-sellers-carousel";
import { HomeFaq } from "@/components/home/home-faq";
import type { Product } from "@/lib/types";

export const revalidate = 60;

// Provided product images for the auto-scrolling rail (public/carousel/).
const RAIL_IMAGES = Array.from({ length: 13 }, (_, i) =>
  encodeURI(`/carousel/carousel (${i + 1}).png`),
);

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

  let newArrivals: Product[] = [];
  let bestSellers: Product[] = [];
  let all: Product[] = [];

  try {
    [newArrivals, bestSellers, all] = await Promise.all([
      getProducts({ orderby: "date", perPage: 4 }),
      getProducts({ orderby: "popularity", perPage: 8 }),
      getProducts({ perPage: 100 }),
    ]);
  } catch {
    // graceful degradation — sections render conditionally on non-empty arrays
  }

  // Derive unique categories from all products
  const categoryMap = new Map<string, string>();
  all.forEach((p) =>
    p.categories.forEach((c) => {
      if (!categoryMap.has(c.slug)) categoryMap.set(c.slug, c.name);
    })
  );
  const categories = Array.from(categoryMap.entries()).map(([slug, name]) => ({ slug, name }));

  // Bundles = products tagged with the "bundles" category
  const bundles = all.filter((p) => p.categories.some((c) => c.slug === "bundles"));

  // Vial rail — up to 16 products, doubled for seamless CSS loop
  const railProducts = (all.length > 0 ? all : newArrivals).slice(0, 16);

  // i18n arrays
  const faqItems = asArray<{ question: string; answer: string }>(tf.raw("items"));
  const statsItems = asArray<{ num: string; label: string }>(t.raw("stats"));
  const whyItems = asArray<{ num: string; title: string; body: string }>(t.raw("why"));
  const stepsItems = asArray<{ n: string; title: string; body: string }>(t.raw("steps"));
  const compareBad = asArray<string>(t.raw("compareBad"));
  const compareGood = asArray<string>(t.raw("compareGood"));
  const offersItems = asArray<{ num: string; title: string; body: string }>(t.raw("offers"));
  const ctaChips = asArray<string>(t.raw("ctaChips"));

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
            <h1 className="hero__title">
              {t("heroLead")} {t("heroMid")}{" "}
              <span className="hero__focus">{t("heroFocus")}</span>
            </h1>
            <p className="lede">{t("heroLede")}</p>
            <div className="hero__cta">
              <Link href="/products" className="btn btn--primary">
                {t("ctaBrowse")} <span className="arw">→</span>
              </Link>
              <Link href="/bundles" className="btn btn--ghost">
                {t("heroSecondary")}
              </Link>
            </div>
            <div className="hero__ruo">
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
              <span>
                <b>{t("heroTagStrong")}</b>
              </span>
              <span>{t("heroTag")}</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── RESTOCK BANNER ────────────────────────────────────────────────────── */}
      <section className="wrap section--tight">
        <div className="restock reveal">
          <div>
            <span className="restock__tag">{t("restockTag")}</span>
            <h3>{t("restockTitle")}</h3>
            <p>{t("restockBody")}</p>
            <Link href="/products" className="btn btn--on-dark">
              {t("restockCta")} <span className="arw">→</span>
            </Link>
          </div>
          <div className="restock__offers">
            {offersItems.map((offer) => (
              <div key={offer.num} className="offer">
                <span className="offer__num">{offer.num}</span>
                <span>
                  <b>{offer.title}</b>
                  <span>{offer.body}</span>
                </span>
              </div>
            ))}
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
                {cat.name}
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
        <div className="vrail">
          <div className="vrail__track">
            {[...railProducts, ...railProducts].map((product, i) => (
              <Link
                key={`${product.id}-${i}`}
                href={`/products/${product.slug}`}
                className="vcard"
                aria-label={product.name}
              >
                <span className="vcard__img">
                  <Image
                    src={RAIL_IMAGES[i % RAIL_IMAGES.length]}
                    alt={product.name}
                    fill
                    sizes="210px"
                    className="object-cover"
                  />
                </span>
                <span className="vcard__scrim" aria-hidden="true" />
                {product.categories[0] && (
                  <span className="vcard__tag">{product.categories[0].name}</span>
                )}
                <span className="vcard__name">{product.name}</span>
                <span className="vcard__go" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none">
                    <path
                      d="M5 12h14M13 6l6 6-6 6"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </Link>
            ))}
          </div>
        </div>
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
            <span className="eyebrow">{t("whyHeading")}</span>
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
                const price = formatPrice(bundle.prices);
                // Code chips from non-bundles categories + name fallback
                const chips = bundle.categories
                  .filter((c) => c.slug !== "bundles")
                  .slice(0, 2)
                  .map((c) => c.name.toUpperCase().slice(0, 8));
                if (chips.length < 3) chips.push(bundle.name.slice(0, 6).toUpperCase());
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
                    <h3>{bundle.name}</h3>
                    <div className="stack__items">
                      {([0, 1, 2] as const).map((j) => (
                        <div key={j} className="stack__vial">
                          <Vial tone={TONES[(bi + j) % 3]} />
                        </div>
                      ))}
                    </div>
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
