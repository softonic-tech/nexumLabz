import { absoluteUrl, siteOrigin } from "@/lib/site";
import { DEFAULT_STOREFRONT_LOCALE } from "@nexum/i18n";
import { INSTAGRAM_URL, SUPPORT_EMAIL, TELEGRAM_URL, TIKTOK_URL } from "@/lib/social";

/**
 * schema.org `Organization` + `WebSite`.
 *
 * Deux blocs insérés dans chaque page : l’entité « marque » que Google relie
 * aux profils sociaux (sameAs), et le site dont elle est l’éditeur. Sans eux,
 * les snippets de marque (knowledge panel, carré à droite) n’ont aucun signal
 * à agréger ; avec eux, les profils sociaux de la marque sont rattachés à une
 * même identité dans l’index.
 */
export function OrganizationJsonLd() {
  const origin = siteOrigin();
  const home = absoluteUrl(DEFAULT_STOREFRONT_LOCALE, "/");
  const logoUrl = `${origin}/icon.png`;

  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}#organization`,
        name: "Nexum Labs",
        url: home,
        logo: logoUrl,
        email: SUPPORT_EMAIL,
        /* sameAs : les profils officiels déclarés par la marque. Google les lie
           au knowledge panel et stop les comptes usurpateurs d’apparaître
           comme profils officiels. */
        sameAs: [INSTAGRAM_URL, TIKTOK_URL, TELEGRAM_URL],
      },
      {
        "@type": "WebSite",
        "@id": `${origin}#website`,
        url: home,
        name: "Nexum Labs",
        publisher: { "@id": `${origin}#organization` },
        inLanguage: ["en", "es", "fr", "nl"],
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
