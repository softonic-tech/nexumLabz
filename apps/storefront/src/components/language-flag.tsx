import type { Locale } from "@nexum/contracts";

interface LanguageFlagProps {
  readonly locale: Locale;
  /** Extra classes on top of `language-flag` (size overrides, mostly). */
  readonly className?: string;
}

/**
 * The flag drawn next to a language name — the header switcher and the age
 * gate's language picker share it.
 *
 * DECORATIVE BY CONTRACT: it is always `aria-hidden`, and the language name
 * beside it is the accessible label. English is shown with the UK flag, the
 * convention for an EU shop.
 *
 * The fills are the flags' own official colours, not theme colours, which is
 * why this is the one component that legitimately carries raw hex values.
 */
export function LanguageFlag({ locale, className }: LanguageFlagProps) {
  const classes = className === undefined ? "language-flag" : `language-flag ${className}`;

  if (locale === "es") {
    return (
      <svg viewBox="0 0 24 16" className={classes} aria-hidden="true">
        <path fill="#AA151B" d="M0 0h24v16H0z" />
        <path fill="#F1BF00" d="M0 4h24v8H0z" />
      </svg>
    );
  }
  if (locale === "nl") {
    return (
      <svg viewBox="0 0 24 16" className={classes} aria-hidden="true">
        <path fill="#21468B" d="M0 0h24v16H0z" />
        <path fill="#fff" d="M0 0h24v10.667H0z" />
        <path fill="#AE1C28" d="M0 0h24v5.333H0z" />
      </svg>
    );
  }
  if (locale === "fr") {
    return (
      <svg viewBox="0 0 24 16" className={classes} aria-hidden="true">
        <path fill="#ED2939" d="M16 0h8v16h-8z" />
        <path fill="#fff" d="M8 0h8v16H8z" />
        <path fill="#002395" d="M0 0h8v16H0z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 16" className={classes} aria-hidden="true">
      <path fill="#012169" d="M0 0h24v16H0z" />
      <path stroke="#fff" strokeWidth="4" d="m0 0 24 16M24 0 0 16" />
      <path stroke="#C8102E" strokeWidth="1.5" d="m0 0 24 16M24 0 0 16" />
      <path stroke="#fff" strokeWidth="6" d="M12 0v16M0 8h24" />
      <path stroke="#C8102E" strokeWidth="2.5" d="M12 0v16M0 8h24" />
    </svg>
  );
}
