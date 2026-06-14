import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export function Footer() {
  const tc = useTranslations("common");
  const tf = useTranslations("footer");
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto max-w-7xl space-y-8 px-6 py-12">
        <div className="grid gap-8 sm:grid-cols-3">
          <div>
            <p className="font-mono text-sm tracking-widest text-white">
              NEXUM<span className="text-accent">LABS</span>
            </p>
            <p className="mt-2 text-sm text-zinc-400">{tf("tagline")}</p>
          </div>
          <nav className="space-y-2 text-sm text-zinc-400" aria-label={tf("shopHeading")}>
            <Link className="block hover:text-white" href="/products">{tc("nav.products")}</Link>
            <Link className="block hover:text-white" href="/bundles">{tc("nav.bundles")}</Link>
            <Link className="block hover:text-white" href="/affiliate">{tf("affiliate")}</Link>
            <Link className="block hover:text-white" href="/contact">{tc("nav.contact")}</Link>
          </nav>
          <nav className="space-y-2 text-sm text-zinc-400" aria-label={tf("legalHeading")}>
            <Link className="block hover:text-white" href="/terms">{tf("terms")}</Link>
            <Link className="block hover:text-white" href="/privacy">{tf("privacy")}</Link>
            <Link className="block hover:text-white" href="/shipping-returns">{tf("shipping")}</Link>
          </nav>
        </div>
        <p data-testid="compliance-disclaimer" className="border-t border-line pt-6 text-xs leading-relaxed text-zinc-500">
          {tf("disclaimer")}
        </p>
      </div>
    </footer>
  );
}
