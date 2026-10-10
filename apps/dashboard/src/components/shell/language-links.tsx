"use client";

import { useLocale, useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

/**
 * Compact ES · EN · FR switcher for chrome that has no account menu — the
 * partner area's header. Each link keeps the current route and swaps only the
 * locale; the active one is marked `aria-current` rather than hidden, so the
 * row always reads the same.
 */
export function LanguageLinks() {
  const t = useTranslations("common");
  const pathname = usePathname();
  const active = useLocale();

  return (
    <nav aria-label={t("language")} className="flex items-center gap-1">
      {routing.locales.map((locale) => (
        <Link
          key={locale}
          href={pathname}
          locale={locale}
          aria-label={t(`localeName.${locale}`)}
          {...(locale === active ? { "aria-current": "true" as const } : {})}
          className={`rounded-[var(--r-control)] px-2 py-1 font-mono text-[12px] font-semibold uppercase no-underline ${
            locale === active
              ? "bg-[var(--accent-soft)] text-[var(--accent-ink)]"
              : "text-[var(--label-secondary)] hover:text-[var(--label)]"
          }`}
        >
          {locale}
        </Link>
      ))}
    </nav>
  );
}
