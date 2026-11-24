import type { Metadata } from "next";
import { Bebas_Neue, Schibsted_Grotesk, Instrument_Serif, JetBrains_Mono, Montserrat, Poppins } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { NextIntlClientProvider } from "next-intl";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { routing } from "@/i18n/routing";
import { fetchCategories } from "@/lib/api";
import { AgeGate } from "@/components/age-gate";
import { Analytics } from "@/components/analytics";
import { gtmHeadScript } from "@/lib/analytics/google-consent";
import { gtmContainerId } from "@/lib/analytics/trackers";
import { Footer } from "@/components/footer";
import { CartProvider } from "@/components/cart-provider";
import { Header } from "@/components/header";
import { OrganizationJsonLd } from "@/components/organization-json-ld";
import { siteOrigin } from "@/lib/site";
import { UnverifiedBanner } from "@/components/unverified-banner";
import "../globals.css";

const schibsted = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-schibsted",
});
const instrument = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-instrument",
});
/**
 * The home banner's headline face. The client's mockup sets "PREMIUM PEPTIDES
 * ACROSS EUROPE" in a heavy geometric sans; Montserrat ExtraBold is the closest
 * free match. One weight only — it is used for that one line.
 */
const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["800"],
  variable: "--font-banner",
});
/** Every price in the store, and the certificate card's measured-purity panel. */
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-poppins",
});
/**
 * The Black Month promotion banner's display face (client's chosen design,
 * 2026-11-17). One weight exists; `swap` so the banner never waits on it.
 */
const bebas = Bebas_Neue({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-bebas",
  display: "swap",
});
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-jetbrains",
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    // Resolves the relative share image (`lib/page-metadata.ts`) to an absolute URL.
    metadataBase: new URL(siteOrigin()),
    title: { default: t("title"), template: "%s | Nexum Labs" },
    description: t("description"),
    // Lets a result show the full product photo and an uncut snippet; a page's
    // own `robots` (sign-in, checkout) still replaces this.
    robots: {
      index: true,
      follow: true,
      googleBot: { "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
    },
  };
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

interface LocaleLayoutProps {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}

export default async function LocaleLayout({ children, params }: LocaleLayoutProps) {
  const { locale } = await params;

  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);

  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  // Categories power the footer's "Categorías" column. Caught, not awaited bare:
  // an API outage should still render the (cached, ISR) page shell — the footer
  // just loses one column rather than the whole layout 500ing.
  const categories = await fetchCategories({ locale: activeLocale }).catch(() => []);
  // Validated against the documented GTM-XXXX shape: it is inlined into a script.
  const gtmId = gtmContainerId();

  // THE SESSION IS DELIBERATELY NOT RESOLVED HERE, and this is load-bearing.
  //
  // Every catalogue route is ISR (`export const revalidate = 60`), so whatever
  // this layout renders is produced once and served to every visitor until the
  // cache is purged. A viewer resolved here was therefore baked into shared
  // HTML: signed-in customers kept seeing "Sign in", and the reverse would have
  // cached one customer's name for strangers.
  //
  // `Header` fetches the identity after hydration instead. See
  // `app/api/auth/session/route.ts` for why that is preferable to making this
  // layout dynamic, which would work and would cost the storefront its ISR.
  return (
    <html
      lang={locale}
      className={`${schibsted.variable} ${instrument.variable} ${jetbrains.variable} ${montserrat.variable} ${poppins.variable} ${bebas.variable}`}
    >
      {gtmId !== null && (
        <head>
          {/* Tag Manager under Consent Mode v2: consent DENIED until the
              banner says otherwise. Server-rendered so it runs before
              hydration and Google's installation check can see it. */}
          {/* Ad pixels (TikTok) live in this container, not in the site's
              code: the client manages them there (November 2026). */}
          <script id="gtm-consent-mode" dangerouslySetInnerHTML={{ __html: gtmHeadScript(gtmId) }} />
        </head>
      )}
      <body className="font-sans antialiased">
        <OrganizationJsonLd locale={activeLocale} />
        <NextIntlClientProvider>
          {/* MOUNTED FIRST, and outside `CartProvider` — it needs no cart
              context, and its own note explains why it resolves on the client
              and portals to `document.body` regardless of where in the tree
              it sits. Everything else stays mounted underneath it; the gate
              makes the rest of the page `inert` itself while it is open. */}
          <AgeGate />
          {/* The welcome-offer popup (`components/email-offer-popup.tsx`) is
              OFF while the Black Month 2x1 runs, at the client's request
              (November 2026). It is unmounted, not deleted: to bring it back,
              render <EmailOfferPopup /> here again. */}
          <Analytics />
          <CartProvider>
            <Header categories={categories} />
            {/* A PROMPT, NOT A GATE, and it resolves the session on the CLIENT
                for the same reason the header does — see the note above about
                ISR. It renders nothing at all unless the viewer is signed in
                with an unconfirmed address, so it costs a cached page nothing. */}
            <UnverifiedBanner />
            <main className="min-h-screen">{children}</main>
            <Footer categories={categories} />
          </CartProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
