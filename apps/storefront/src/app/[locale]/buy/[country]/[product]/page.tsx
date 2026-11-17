import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { slugSchema, type Locale, type PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { formatMoney } from "@nexum/money";

import { CertificateTable } from "@/components/certificate-table";
import { JsonLd, breadcrumbSchema } from "@/components/json-ld";
import { Link, permanentRedirect } from "@/i18n/navigation";
import { fetchCertificates, fetchProductBySlug } from "@/lib/api";
import { findMoleculePage } from "@/lib/catalog/certificate-pages";
import { dosageLabel, dosagePages } from "@/lib/catalog/dosage";
import { pickTranslation, purchasableVariants } from "@/lib/catalog/view";
import { fitDescription, shareCard } from "@/lib/page-metadata";
import {
  COUNTRY_PRODUCT_LOCALES,
  FREE_SHIPPING_FROM,
  SHIPPING_RATES,
  findServedCountry,
  isProductCountry,
  productCountries,
  type ProductCountrySlug,
  type ServedCountry,
} from "@/lib/shipping/served-countries";
import { absoluteUrl, localeAlternates } from "@/lib/site";

/**
 * "<product> delivered to <country>" — one product, for a buyer in one
 * country: its dosages and prices, its published analyses, and what delivery
 * to that country costs and takes.
 *
 * ONLY IN THE LANGUAGES `COUNTRY_PRODUCT_LOCALES` GIVES THE COUNTRY; any other
 * locale is sent to the product page, which is that locale's answer to the
 * same search. A page that existed in every language for every country would
 * be the product page copied forty times with one word changed.
 */
export const revalidate = 60;

interface ProductCountryPageProps {
  params: Promise<{ locale: string; country: string; product: string }>;
}

interface Resolved {
  readonly locale: Locale;
  readonly country: { readonly code: ServedCountry["code"]; readonly slug: ProductCountrySlug };
  readonly locales: readonly Locale[];
  readonly product: PublicProduct;
  readonly name: string;
  readonly path: string;
}

/**
 * The page of the URL; a redirect target when the country has no such page in this
 * locale (the product page answers instead); undefined for a 404.
 */
async function resolve(
  params: ProductCountryPageProps["params"],
): Promise<Resolved | { readonly redirectTo: string; readonly locale: Locale } | undefined> {
  const { locale: rawLocale, country: countrySlug, product: productSlug } = await params;
  const locale = isStorefrontLocale(rawLocale) ? rawLocale : DEFAULT_STOREFRONT_LOCALE;
  const country = findServedCountry(countrySlug);
  const slug = slugSchema.safeParse(productSlug);
  if (country === undefined || !slug.success) return undefined;

  const product = await fetchProductBySlug(slug.data, { locale });
  if (product === null) return undefined;

  const countryKey = country.slug;
  const locales: readonly Locale[] = isProductCountry(countryKey) ? COUNTRY_PRODUCT_LOCALES[countryKey] : [];
  if (!isProductCountry(countryKey) || !locales.includes(locale)) {
    return { redirectTo: `/products/${product.slug}`, locale };
  }

  return {
    locale,
    country: { code: country.code, slug: countryKey },
    locales,
    product,
    name: pickTranslation(product, locale)?.name ?? product.slug,
    // The product's CURRENT slug: the API also resolves historic ones.
    path: `/buy/${countryKey}/${product.slug}`,
  };
}

export async function generateMetadata({ params }: ProductCountryPageProps): Promise<Metadata> {
  const resolved = await resolve(params);
  if (resolved === undefined || "redirectTo" in resolved) return {};
  const { locale, country, product, name, path } = resolved;
  const t = await getTranslations({ locale, namespace: "buy" });
  const where = t(`in.${country.slug}`);
  const cheapest = purchasableVariants(product).at(0);
  const [pickup] = SHIPPING_RATES;

  const title = t("product.metaTitle", { name, in: where });
  const description = fitDescription(
    t("product.metaDescription", {
      name,
      in: where,
      price: cheapest === undefined ? "" : formatMoney(cheapest.price.gross, cheapest.price.currency, locale),
      pickup: pickup === undefined ? "" : formatMoney(pickup.gross, "EUR", locale),
    }),
  );
  const canonical = absoluteUrl(locale, path);
  return {
    title,
    description,
    alternates: { canonical, languages: localeAlternates(path, resolved.locales) },
    openGraph: shareCard({ locale, url: canonical, title, description }),
  };
}

export default async function ProductCountryPage({ params }: ProductCountryPageProps) {
  const resolved = await resolve(params);
  if (resolved === undefined) notFound();
  if ("redirectTo" in resolved) {
    permanentRedirect({ href: resolved.redirectTo, locale: resolved.locale });
    // Unreachable — the redirect throws — but its type does not say so.
    notFound();
  }
  const { locale, country, product, name, path } = resolved;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "buy" });
  const tProduct = await getTranslations({ locale, namespace: "product" });
  const tCoa = await getTranslations({ locale, namespace: "coa" });
  const where = t(`in.${country.slug}`);
  const url = absoluteUrl(locale, path);
  const productUrl = absoluteUrl(locale, `/products/${product.slug}`);

  const dosages = dosagePages(product);
  const variants = purchasableVariants(product);
  // The register that cannot be read hides the analyses, never the page.
  const analyses = await fetchCertificates()
    .then((certificates) => findMoleculePage(certificates, product.slug))
    .catch(() => undefined);
  const others = productCountries(locale).filter((entry) => entry.slug !== country.slug);

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <JsonLd
        data={breadcrumbSchema([
          { name: "Nexum Labs", url: absoluteUrl(locale, "/") },
          { name: t("heading", { in: where }), url: absoluteUrl(locale, `/buy/${country.slug}`) },
          { name, url },
        ])}
      />
      {/* About one country and one product; the offer itself stays on the
          product page, referenced by URL. */}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebPage",
          "@id": `${url}#webpage`,
          url,
          name: t("product.heading", { name, in: where }),
          inLanguage: locale,
          about: [
            { "@type": "Country", identifier: country.code },
            { "@type": "Product", name, url: productUrl },
          ],
        }}
      />

      <nav aria-label={t("heading", { in: where })} className="text-xs text-muted2">
        <Link href={`/buy/${country.slug}`} className="hover:text-accent">
          {t("heading", { in: where })}
        </Link>
        <span aria-hidden="true"> / </span>
        <span>{name}</span>
      </nav>
      <header className="mt-2 max-w-3xl">
        <h1 className="text-3xl font-semibold text-ink">{t("product.heading", { name, in: where })}</h1>
        <p className="mt-3 text-muted">{t("product.lede", { name, in: where })}</p>
        <p className="mt-3 text-muted">{t(`product.countries.${country.slug}`)}</p>
        <p className="mt-3 text-sm text-muted2">{tProduct("usageNote")}</p>
        <p className="mt-6">
          <Link href={`/products/${product.slug}`} className="btn btn--primary">
            {t("product.viewProduct", { name })}
          </Link>
        </p>
      </header>

      <section className="mt-12 max-w-3xl">
        <h2 className="mb-4 text-xl font-semibold text-ink">{t("product.pricesHeading", { name })}</h2>
        <div className="legal-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{tProduct("variantHeading")}</th>
                <th scope="col">{t("product.price")}</th>
                <th scope="col">{t("product.availability")}</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((variant) => {
                const dosage = dosages.find((page) => page.variant.id === variant.id);
                const label = dosageLabel(variant, locale) ?? name;
                return (
                  <tr key={variant.id}>
                    <td>
                      <Link
                        href={dosage === undefined ? `/products/${product.slug}` : `/products/${product.slug}/${dosage.slug}`}
                        className="text-accent hover:underline"
                      >
                        {label}
                      </Link>
                    </td>
                    <td data-label={t("product.price")} className="legal-table__figure font-figure">
                      {formatMoney(variant.price.gross, variant.price.currency, locale)}
                    </td>
                    <td data-label={t("product.availability")}>
                      {variant.inventory.available > 0
                        ? tProduct("inStock")
                        : variant.inventory.allowBackorder
                          ? tProduct("backorder")
                          : tProduct("soldOut")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-12 max-w-3xl">
        <h2 className="mb-4 text-xl font-semibold text-ink">{t("ratesHeading", { in: where })}</h2>
        <div className="legal-table">
          <table>
            <tbody>
              {SHIPPING_RATES.map((rate) => (
                <tr key={rate.key}>
                  <td>{t(`rates.${rate.key}`)}</td>
                  <td className="legal-table__figure font-figure">{formatMoney(rate.gross, "EUR", locale)}</td>
                  <td>{t("rates.transit", { min: rate.transitDays[0], max: rate.transitDays[1] })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-muted">
          {t("freeShipping", { amount: formatMoney(FREE_SHIPPING_FROM, "EUR", locale) })} {t("dispatch")}
        </p>
        <p className="mt-2 text-sm">
          <Link href="/shipping-returns" className="text-accent hover:underline">
            {t("shippingLink")}
          </Link>
        </p>
      </section>

      {analyses !== undefined && (
        <section className="mt-12 max-w-3xl">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("product.analysesHeading", { name })}</h2>
          <CertificateTable
            pages={[analyses]}
            locale={locale}
            showCompound={false}
            t={(key) => tCoa(`table.${key}`)}
          />
          <p className="mt-4 text-sm">
            <Link href={`/coa/${analyses.productSlug}`} className="text-accent hover:underline">
              {tProduct("labAnalysesLink", { product: name, count: analyses.lots.length })}
            </Link>
          </p>
        </section>
      )}

      {others.length > 0 && (
        <nav aria-label={t("product.otherCountries", { name })} className="mt-16 border-t border-line pt-10 text-sm text-muted">
          <span className="text-muted2">{t("product.otherCountries", { name })} </span>
          {others.map((entry, index) => (
            <span key={entry.slug}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <Link href={`/buy/${entry.slug}/${product.slug}`} className="text-accent hover:underline">
                {t(`in.${entry.slug}`)}
              </Link>
            </span>
          ))}
        </nav>
      )}
    </div>
  );
}
