import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { formatMoney } from "@nexum/money";

import { ProductGrid } from "@/components/product-grid";
import { Link } from "@/i18n/navigation";
import { fetchAllProducts, fetchProducts } from "@/lib/api";
import { catalogKindQuery } from "@/lib/catalog/listing";
import { languageTag, pickTranslation } from "@/lib/catalog/view";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import {
  FREE_SHIPPING_FROM,
  SERVED_COUNTRIES,
  SHIPPING_RATES,
  findServedCountry,
  productCountries,
  type ServedCountry,
} from "@/lib/shipping/served-countries";
import { JsonLd, breadcrumbSchema } from "@/components/json-ld";
import { pageMetadata } from "@/lib/page-metadata";
import { absoluteUrl } from "@/lib/site";

export const revalidate = 60;

const FEATURED_PRODUCTS = 8;

interface CountryPageProps {
  params: Promise<{ locale: string; country: string }>;
}

export function generateStaticParams() {
  return SERVED_COUNTRIES.map((country) => ({ country: country.slug }));
}

async function resolve(params: CountryPageProps["params"]) {
  const { locale, country: slug } = await params;
  const activeLocale: Locale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const country = findServedCountry(slug);
  return { locale, activeLocale, country };
}

function money(locale: Locale, amount: (typeof SHIPPING_RATES)[number]["gross"]): string {
  return formatMoney(amount, "EUR", locale);
}

export async function generateMetadata({ params }: CountryPageProps): Promise<Metadata> {
  const { activeLocale, country } = await resolve(params);
  if (country === undefined) return {};
  const t = await getTranslations({ locale: activeLocale, namespace: "buy" });
  const where = t(`in.${country.slug}`);
  const [pickup, ups] = SHIPPING_RATES;
  return pageMetadata({
    locale: activeLocale,
    path: `/buy/${country.slug}`,
    title: t("meta.title", { in: where }),
    description: t("meta.description", {
      in: where,
      pickup: pickup === undefined ? "" : money(activeLocale, pickup.gross),
      ups: ups === undefined ? "" : money(activeLocale, ups.gross),
      free: money(activeLocale, FREE_SHIPPING_FROM),
    }),
  });
}

/**
 * "Buy research peptides in <country>" — one page per country the store ships
 * to: that country's delivery options and prices, popular products, and links
 * to the others. The prices are the shipping page's (`SHIPPING_RATES`).
 */
export default async function CountryPage({ params }: CountryPageProps) {
  const { locale, activeLocale, country } = await resolve(params);
  setRequestLocale(locale);
  if (country === undefined) notFound();

  const t = await getTranslations({ locale: activeLocale, namespace: "buy" });
  const where = t(`in.${country.slug}`);
  const names = new Intl.DisplayNames([languageTag(activeLocale)], { type: "region" });
  const others: readonly ServedCountry[] = SERVED_COUNTRIES.filter((entry) => entry.slug !== country.slug);

  const products = await fetchProducts({
    sort: "manual",
    limit: FEATURED_PRODUCTS,
    locale: activeLocale,
    ...catalogKindQuery({ category: null, search: undefined }),
  })
    .then((page) => page.items)
    .catch(() => []);

  // The country's own product pages, only in the languages it has them in.
  const productLinks = productCountries(activeLocale).some((entry) => entry.slug === country.slug)
    ? (await fetchAllProducts({ locale: activeLocale }).catch(() => [])).map((product) => ({
        slug: product.slug,
        name: pickTranslation(product, activeLocale)?.name ?? product.slug,
      }))
    : [];

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <JsonLd
        data={breadcrumbSchema([
          { name: "Nexum Labs", url: absoluteUrl(activeLocale, "/") },
          { name: t("heading", { in: where }), url: absoluteUrl(activeLocale, `/buy/${country.slug}`) },
        ])}
      />
      {/* What the page is about, in a form a crawler reads: delivery to one country. */}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebPage",
          url: absoluteUrl(activeLocale, `/buy/${country.slug}`),
          name: t("heading", { in: where }),
          inLanguage: activeLocale,
          about: { "@type": "Country", identifier: country.code },
        }}
      />
      <header className="max-w-3xl">
        <h1 className="text-3xl font-semibold text-ink">{t("heading", { in: where })}</h1>
        <p className="mt-3 text-muted">{t("intro", { in: where })}</p>
      </header>

      <section className="mt-10 max-w-3xl">
        <h2 className="mb-4 text-xl font-semibold text-ink">{t("ratesHeading", { in: where })}</h2>
        <table className="w-full text-left text-sm">
          <tbody className="divide-y divide-line">
            {SHIPPING_RATES.map((rate) => (
              <tr key={rate.key}>
                <th scope="row" className="py-3 pr-4 font-medium text-ink">
                  {t(`rates.${rate.key}`)}
                </th>
                <td className="py-3 pr-4 text-ink">{money(activeLocale, rate.gross)}</td>
                <td className="py-3 text-muted">
                  {t("rates.transit", { min: rate.transitDays[0], max: rate.transitDays[1] })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-sm text-muted">
          {t("freeShipping", { amount: money(activeLocale, FREE_SHIPPING_FROM) })} {t("dispatch")}
        </p>
        <p className="mt-2 text-sm">
          <Link href="/shipping-returns" className="text-accent hover:underline">
            {t("shippingLink")}
          </Link>
          <span aria-hidden="true"> · </span>
          <Link href={LOCALIZED_PAGES.legit[activeLocale]} className="text-accent hover:underline">
            {t("legitLink")}
          </Link>
          <span aria-hidden="true"> · </span>
          <Link href="/coa" className="text-accent hover:underline">
            {t("coaLink")}
          </Link>
        </p>
      </section>

      {products.length > 0 && (
        <section className="mt-16 border-t border-line pt-10">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("productsHeading")}
          </h2>
          <div className="mt-6">
            <ProductGrid products={products} showFilters={false} />
          </div>
          <p className="mt-6 text-sm">
            <Link href="/products" className="text-accent hover:underline">
              {t("allProducts")}
            </Link>
          </p>
        </section>
      )}

      {productLinks.length > 0 && (
        <section className="mt-16 border-t border-line pt-10">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("product.productsHeading", { in: where })}
          </h2>
          {/* Plain links, so a crawler reaches every product's page for this country. */}
          <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {productLinks.map((entry) => (
              <li key={entry.slug}>
                <Link href={`/buy/${country.slug}/${entry.slug}`} className="text-accent hover:underline">
                  {entry.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav aria-label={t("otherCountries")} className="mt-16 border-t border-line pt-10 text-sm text-muted">
        <span className="text-muted2">{t("otherCountries")} </span>
        {others.map((entry, index) => (
          <span key={entry.slug}>
            {index > 0 && <span aria-hidden="true"> · </span>}
            <Link href={`/buy/${entry.slug}`} className="text-accent hover:underline">
              {names.of(entry.code) ?? entry.code}
            </Link>
          </span>
        ))}
      </nav>
    </div>
  );
}
