import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import type { CategoryListItem } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { IconTelegram } from "@/components/icon-telegram";
import { CookiePreferencesButton } from "@/components/analytics";
import { consentTrackersConfigured } from "@/lib/analytics/trackers";
import { accountUrl, ordersUrl } from "@/lib/account";
import { categoryName, languageTag } from "@/lib/catalog/view";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { SERVED_COUNTRIES } from "@/lib/shipping/served-countries";
import { PaymentMarks } from "@/components/payment-marks";
import { INSTAGRAM_URL, SUPPORT_EMAIL, TELEGRAM_URL, TIKTOK_URL } from "@/lib/social";

/** The category slug reserved for the bundles feature — never a browsable category. */
const BUNDLES_CATEGORY_SLUG = "bundles";


function IconTikTok() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M16.5 3c.4 2.2 1.8 3.7 4 3.9v2.7c-1.4.1-2.7-.3-4-1.1v6.2a5.6 5.6 0 1 1-4.8-5.5v2.8a2.8 2.8 0 1 0 2 2.7V3h2.8Z"
        fill="currentColor"
      />
    </svg>
  );
}

function IconInstagram() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.3" cy="6.7" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconMail() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

function IconTruck() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h11v10H3zM14 9h4l3 3v4h-7" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17.5" cy="17.5" r="1.8" />
    </svg>
  );
}

function IconLock() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function IconChat() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  );
}

export interface FooterProps {
  /** Fetched by the layout, which is the one place ISR data already gets read. */
  readonly categories?: readonly CategoryListItem[];
}

export function Footer({ categories = [] }: FooterProps) {
  const tf = useTranslations("footer");
  const locale = useLocale();
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const regionNames = new Intl.DisplayNames([languageTag(activeLocale)], { type: "region" });

  // Both null when no dashboard origin is configured; the column collapses
  // rather than rendering links to a guessed hostname.
  const account = accountUrl(activeLocale);
  const orders = ordersUrl(activeLocale);

  const browsableCategories = categories.filter((c) => c.slug !== BUNDLES_CATEGORY_SLUG);

  return (
    <footer className="footer">
      <div className="wrap">
        {/* The two long trust tiles the client circled in their reference
            (2026-11-03) — the other two in it ("90-day guarantee", "free
            shipping from CDMX") were crossed out as not applying here. */}
        <ul className="footer__trust">
          <li>
            <span className="footer__trust-icon"><IconLock /></span>
            <span>
              <b>{tf("trustSecureTitle")}</b>
              <span>{tf("trustSecureBody")}</span>
            </span>
          </li>
          <li>
            <span className="footer__trust-icon"><IconChat /></span>
            <span>
              <b>{tf("trustSupportTitle")}</b>
              <span>{tf("trustSupportBody")}</span>
            </span>
          </li>
        </ul>

        <div className="footer__top">
          <div className="footer__brand">
            {/* The brand MARK (the favicon), not the wide wordmark — the client
                circled Optima's round icon + description (roadmap NX-17). The
                description names the brand, so the mark needs no wordmark. */}
            <Image
              src="/icon-192.png"
              alt="Nexum Labs"
              width={56}
              height={56}
              className="footer__mark"
              data-testid="footer-mark"
            />
            <p>{tf("blurb")}</p>

            <ul className="footer__contact">
              <li>
                <IconMail />
                <a href={`mailto:${SUPPORT_EMAIL}`} aria-label={`${tf("supportEmailLabel")}: ${SUPPORT_EMAIL}`}>
                  {SUPPORT_EMAIL}
                </a>
              </li>
              <li>
                <IconTruck />
                <span>{tf("shipsEurope")}</span>
              </li>
            </ul>

            <a className="footer__telegram" href={TELEGRAM_URL} target="_blank" rel="noreferrer">
              <span className="footer__telegram-icon">
                <IconTelegram />
              </span>
              <span>
                <b>{tf("telegramHeading")}</b>
                <span className="footer__telegram-sub">{tf("telegramBody")}</span>
              </span>
            </a>

            <div className="footer__social">
              <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" aria-label={tf("telegramHeading")}>
                <IconTelegram />
              </a>
              <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" aria-label="Instagram">
                <IconInstagram />
              </a>
              <a href={TIKTOK_URL} target="_blank" rel="noreferrer" aria-label="TikTok">
                <IconTikTok />
              </a>
              <Link href="/contact" aria-label={tf("contact")}>
                <IconMail />
              </Link>
            </div>
          </div>

          <div className="fcol">
            <h4>{tf("commerceHeading")}</h4>
            <ul>
              <li>
                <Link href="/products">{tf("allProducts")}</Link>
              </li>
              <li>
                <Link href="/bundles">{tf("bundles")}</Link>
              </li>
              <li>
                <Link href="/coa">{tf("certificates")}</Link>
              </li>
              {orders !== null && (
                <li>
                  <a href={orders}>{tf("orders")}</a>
                </li>
              )}
              <li>
                <Link href="/affiliate">{tf("becomeAffiliate")}</Link>
              </li>
            </ul>
          </div>

          {browsableCategories.length > 0 && (
            <div className="fcol">
              <h4>{tf("categoriesHeading")}</h4>
              <ul>
                {browsableCategories.map((category) => (
                  <li key={category.slug}>
                    <Link href={`/products?category=${category.slug}`}>
                      {categoryName(category, activeLocale)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="fcol">
            <h4>{tf("helpHeading")}</h4>
            <ul>
              {account !== null && (
                <li>
                  <a href={account}>{tf("dashboard")}</a>
                </li>
              )}
              <li>
                <Link href="/trust">{tf("trust")}</Link>
              </li>
              <li>
                <Link href="/about">{tf("about")}</Link>
              </li>
              <li>
                <Link href={LOCALIZED_PAGES.legit[activeLocale]}>{tf("legit")}</Link>
              </li>
              <li>
                <Link href="/faq">{tf("faq")}</Link>
              </li>
              <li>
                <Link href="/contact">{tf("contact")}</Link>
              </li>
              <li>
                <Link href="/blog">{tf("blog")}</Link>
              </li>
            </ul>
          </div>

          <div className="fcol">
            <h4>{tf("legalHeading")}</h4>
            <ul>
              <li>
                <Link href="/terms">{tf("terms")}</Link>
              </li>
              <li>
                <Link href="/privacy">{tf("privacy")}</Link>
              </li>
              <li>
                <Link href="/disclaimer">{tf("disclaimerPage")}</Link>
              </li>
              <li>
                <Link href="/notice">{tf("notice")}</Link>
              </li>
              <li>
                <Link href="/shipping-returns">{tf("shipping")}</Link>
              </li>
              <li>
                <Link href="/returns">{tf("returns")}</Link>
              </li>
              {/* Only when analytics is configured — otherwise there is no
                  cookie choice to revisit. */}
              {consentTrackersConfigured() && (
                <li>
                  <CookiePreferencesButton className="footer__link-button" />
                </li>
              )}
            </ul>
          </div>
        </div>

        <p className="footer__legal" data-testid="compliance-disclaimer">
          <span className="footer__legal-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 3 4.5 6.2v5.1c0 4.5 3.1 8.4 7.5 9.7 4.4-1.3 7.5-5.2 7.5-9.7V6.2L12 3Z" />
              <path d="m9.2 12.1 2 2 3.6-3.9" />
            </svg>
          </span>
          <span>
            <b>{tf("disclaimerLead")}</b> {tf("disclaimer")} {tf("disclaimerReadFull")}{" "}
            <Link href="/disclaimer">{tf("disclaimerPage")}</Link>.
          </span>
        </p>

        <div className="footer__secure">
          <div>
            <h4>{tf("secureHeading")}</h4>
            <p>{tf("secureBody")}</p>
          </div>
          <PaymentMarks label={tf("paymentMethodsLabel")} />
        </div>

        <p className="footer__countries">
          {tf("deliverTo")}{" "}
          {SERVED_COUNTRIES.map((country, index) => (
            <span key={country.slug}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <Link href={`/buy/${country.slug}`}>{regionNames.of(country.code) ?? country.code}</Link>
            </span>
          ))}
        </p>

        {/* Names the one official domain, so a copycat store cannot pass as us. */}
        <p className="footer__official">{tf("officialSite")}</p>

        <div className="footer__bar">
          <span>{tf("rights")}</span>
          <span className="made">{tf("madeIn")}</span>
        </div>
      </div>
    </footer>
  );
}
