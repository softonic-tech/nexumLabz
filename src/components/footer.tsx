import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

const accountUrl = `${process.env.NEXT_PUBLIC_WP_URL ?? "https://nexumlabs.eu"}/my-account/`;

export function Footer() {
  const tc = useTranslations("common");
  const tf = useTranslations("footer");

  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer__top">
          <div className="footer__brand">
            <span className="brand">
              <span className="brand__mark">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M5 18L12 6l7 12"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8.5 18L12 12l3.5 6"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.5"
                  />
                </svg>
              </span>
              <span className="brand__name">NexumLabs</span>
            </span>
            <p>{tf("blurb")}</p>
          </div>

          <div className="fcol">
            <h4>{tf("shopHeading")}</h4>
            <ul>
              <li>
                <Link href="/products">{tc("nav.products")}</Link>
              </li>
              <li>
                <Link href="/bundles">{tc("nav.bundles")}</Link>
              </li>
              <li>
                <Link href="/products">{tf("allProducts")}</Link>
              </li>
            </ul>
          </div>

          <div className="fcol">
            <h4>{tf("companyHeading")}</h4>
            <ul>
              <li>
                <Link href="/faq">FAQ</Link>
              </li>
              <li>
                <Link href="/contact">{tc("nav.contact")}</Link>
              </li>
              <li>
                <Link href="/affiliate">{tf("affiliate")}</Link>
              </li>
            </ul>
          </div>

          <div className="fcol">
            <h4>{tf("accountHeading")}</h4>
            <ul>
              <li>
                <a href={accountUrl}>{tc("account")}</a>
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
                <Link href="/shipping-returns">{tf("shipping")}</Link>
              </li>
            </ul>
          </div>
        </div>

        <p className="footer__legal" data-testid="compliance-disclaimer">
          {tf("disclaimer")}
        </p>

        <div className="footer__bar">
          <span>{tf("rights")}</span>
          <span className="made">{tf("madeIn")}</span>
        </div>
      </div>
    </footer>
  );
}
