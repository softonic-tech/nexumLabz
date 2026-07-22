import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { accountUrl, ordersUrl } from "@/lib/account";

export function Footer() {
  const tf = useTranslations("footer");

  // Both null when no dashboard origin is configured; the column collapses
  // rather than rendering links to a guessed hostname.
  const account = accountUrl();
  const orders = ordersUrl();

  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer__top">
          <div className="footer__brand">
            <span className="brand">
              <Image
                src="/logo.png"
                alt="NexumLabs"
                width={1240}
                height={270}
                className="brand__logo brand__logo--on-dark"
              />
            </span>
            <p>{tf("blurb")}</p>
          </div>

          <div className="fcol">
            <h4>{tf("productsHeading")}</h4>
            <ul>
              <li>
                <Link href="/products">{tf("allProducts")}</Link>
              </li>
              <li>
                <Link href="/bundles">{tf("bundles")}</Link>
              </li>
            </ul>
          </div>

          <div className="fcol">
            <h4>{tf("companyHeading")}</h4>
            <ul>
              <li>
                <Link href="/faq">{tf("faq")}</Link>
              </li>
              <li>
                <Link href="/contact">{tf("contact")}</Link>
              </li>
            </ul>
          </div>

          {(account !== null || orders !== null) && (
            <div className="fcol">
              <h4>{tf("accountHeading")}</h4>
              <ul>
                {account !== null && (
                  <li>
                    <a href={account}>{tf("dashboard")}</a>
                  </li>
                )}
                {orders !== null && (
                  <li>
                    <a href={orders}>{tf("orders")}</a>
                  </li>
                )}
              </ul>
            </div>
          )}

          <div className="fcol">
            <h4>{tf("affiliateHeading")}</h4>
            <ul>
              <li>
                <Link href="/affiliate">{tf("becomeAffiliate")}</Link>
              </li>
            </ul>
          </div>

          <div className="fcol footer__legalcol">
            <h4>{tf("legalHeading")}</h4>
            <ul>
              <li>
                <Link href="/terms">{tf("terms")}</Link>
              </li>
              <li>
                <Link href="/privacy">{tf("privacy")}</Link>
              </li>
              <li>
                <Link href="/shipping-returns">{tf("shipping")}</Link>
              </li>
              <li>
                <Link href="/shipping-returns">{tf("returns")}</Link>
              </li>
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
            <Link href="/terms">{tf("termsOfService")}</Link>.
          </span>
        </p>

        <div className="footer__bar">
          <span>{tf("rights")}</span>
          <span className="made">{tf("madeIn")}</span>
        </div>
      </div>
    </footer>
  );
}
