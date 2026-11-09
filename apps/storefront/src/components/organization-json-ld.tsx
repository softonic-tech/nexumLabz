import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES } from "@nexum/i18n";
import { absoluteUrl, siteOrigin } from "@/lib/site";
import { INSTAGRAM_URL, SUPPORT_EMAIL, TELEGRAM_URL, TIKTOK_URL } from "@/lib/social";

/**
 * schema.org `Organization` + `WebSite`, on every page.
 *
 * `sameAs` ties the brand's own social profiles to one entity, which is what a
 * search engine needs to build a brand panel — and what keeps a lookalike
 * account from being read as an official one.
 */
export function OrganizationJsonLd() {
  const origin = siteOrigin();
  const home = absoluteUrl(DEFAULT_STOREFRONT_LOCALE, "/");

  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}#organization`,
        name: "Nexum Labs",
        url: home,
        logo: `${origin}/icon.png`,
        email: SUPPORT_EMAIL,
        sameAs: [INSTAGRAM_URL, TIKTOK_URL, TELEGRAM_URL],
      },
      {
        "@type": "WebSite",
        "@id": `${origin}#website`,
        url: home,
        name: "Nexum Labs",
        publisher: { "@id": `${origin}#organization` },
        inLanguage: [...STOREFRONT_LOCALES],
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
