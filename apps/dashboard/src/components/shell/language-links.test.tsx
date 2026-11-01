import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import frMessages from "../../../messages/fr.json";

interface LinkMockProps {
  readonly href: string;
  readonly locale?: string;
  readonly children: ReactNode;
}

vi.mock("@/i18n/navigation", () => ({
  // `locale` lands on `hrefLang` so each link's TARGET language is assertable.
  Link: ({ href, locale, children, ...rest }: LinkMockProps) => (
    <a href={href} {...(locale === undefined ? {} : { hrefLang: locale })} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/partner",
}));

const { LanguageLinks } = await import("./language-links");

describe("<LanguageLinks />", () => {
  it("links the current page in every language and marks the active one", () => {
    render(
      <NextIntlClientProvider locale="fr" messages={frMessages}>
        <LanguageLinks />
      </NextIntlClientProvider>,
    );

    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("hreflang"))).toEqual(["es", "en", "fr", "nl"]);
    for (const link of links) expect(link).toHaveAttribute("href", "/partner");

    expect(screen.getByRole("link", { name: "Français" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("link", { name: "Español" })).not.toHaveAttribute("aria-current");
  });
});
