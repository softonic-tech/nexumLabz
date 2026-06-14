import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getProducts } from "@/lib/wp/store-api";
import { ProductGrid } from "@/components/product-grid";
import { FaqAccordion } from "@/components/faq-accordion";
import type { FaqEntry } from "@/components/faq-accordion";

export const revalidate = 60;

interface HomePageProps {
  params: Promise<{ locale: string }>;
}

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "home" });
  const tf = await getTranslations({ locale, namespace: "faq" });

  let newArrivals: Awaited<ReturnType<typeof getProducts>> = [];
  let bestSellers: Awaited<ReturnType<typeof getProducts>> = [];

  try {
    [newArrivals, bestSellers] = await Promise.all([
      getProducts({ orderby: "date", perPage: 4 }),
      getProducts({ orderby: "popularity", perPage: 8 }),
    ]);
  } catch {
    // render sections only if non-empty; defaults to [] above
  }

  const asArray = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
  const trustItems = asArray<{ stat: string; label: string }>(t.raw("trust"));
  const whyItems = asArray<{ title: string; body: string }>(t.raw("why"));
  const faqItems = asArray<FaqEntry>(tf.raw("items"));

  return (
    <div className="min-h-screen bg-base">
      {/* Hero */}
      <section className="mx-auto max-w-7xl px-6 py-24 sm:py-32">
        <p
          className="reveal font-mono text-xs tracking-widest text-accent"
          style={{ animationDelay: "0s" }}
        >
          {t("kicker")}
        </p>
        <h1
          className="reveal mt-4 text-4xl font-semibold leading-tight text-white sm:text-6xl"
          style={{ animationDelay: "0.1s" }}
        >
          {t("title")}
        </h1>
        <p
          className="reveal mt-6 max-w-2xl text-lg leading-relaxed text-zinc-400"
          style={{ animationDelay: "0.2s" }}
        >
          {t("subtitle")}
        </p>
        <div
          className="reveal mt-10 flex flex-wrap gap-4"
          style={{ animationDelay: "0.3s" }}
        >
          <Link
            href="/products"
            className="rounded-lg bg-accent px-6 py-3 font-medium text-base transition hover:opacity-90"
          >
            {t("ctaBrowse")}
          </Link>
          <Link
            href="/bundles"
            className="rounded-lg border border-line px-6 py-3 font-medium text-white transition hover:border-zinc-500"
          >
            {t("ctaBundles")}
          </Link>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-6 py-12 sm:grid-cols-3">
          {trustItems.map((item) => (
            <div key={item.stat} className="text-center sm:text-left">
              <p className="font-mono text-xl text-accent">{item.stat}</p>
              <p className="mt-1 text-sm text-zinc-400">{item.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* New arrivals */}
      {newArrivals.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 py-16">
          <h2 className="mb-8 text-2xl font-semibold text-white">{t("newArrivals")}</h2>
          <ProductGrid products={newArrivals} showFilters={false} />
        </section>
      )}

      {/* Best sellers */}
      {bestSellers.length > 0 && (
        <section className="border-y border-line bg-surface">
          <div className="mx-auto max-w-7xl px-6 py-16">
            <h2 className="mb-8 text-2xl font-semibold text-white">{t("bestSellers")}</h2>
            <ProductGrid products={bestSellers} showFilters={false} />
          </div>
        </section>
      )}

      {/* Why us */}
      <section className="mx-auto max-w-7xl px-6 py-16">
        <h2 className="mb-10 text-2xl font-semibold text-white">{t("whyHeading")}</h2>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
          {whyItems.map((item) => (
            <div
              key={item.title}
              className="rounded-lg border border-line bg-surface p-6"
            >
              <p className="font-mono text-sm font-medium text-accent">{item.title}</p>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Bundles teaser */}
      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-7xl px-6 py-16">
          <h2 className="text-2xl font-semibold text-white">{t("bundlesHeading")}</h2>
          <p className="mt-3 max-w-xl text-zinc-400">{t("bundlesBody")}</p>
          <Link
            href="/bundles"
            className="mt-6 inline-block rounded-lg border border-line px-6 py-3 font-medium text-white transition hover:border-zinc-500"
          >
            {t("bundlesCta")}
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-7xl px-6 py-16">
        <h2 className="mb-8 text-2xl font-semibold text-white">{t("faqHeading")}</h2>
        <FaqAccordion entries={faqItems.slice(0, 4)} />
        <div className="mt-6">
          <Link
            href="/faq"
            className="font-mono text-sm text-accent hover:underline"
          >
            {t("faqMore")}
          </Link>
        </div>
      </section>

      {/* Final CTA */}
      <section className="border-t border-line bg-surface">
        <div className="mx-auto max-w-7xl px-6 py-20 text-center">
          <h2 className="text-3xl font-semibold text-white">{t("ctaHeading")}</h2>
          <p className="mt-4 text-zinc-400">{t("ctaBody")}</p>
          <Link
            href="/products"
            className="mt-8 inline-block rounded-lg bg-accent px-8 py-3 font-medium text-base transition hover:opacity-90"
          >
            {t("ctaButton")}
          </Link>
        </div>
      </section>
    </div>
  );
}
