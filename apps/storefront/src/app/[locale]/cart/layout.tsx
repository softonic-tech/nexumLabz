import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

/**
 * The basket's metadata. A layout, because the page itself is a client
 * component and cannot export any.
 *
 * Never in an index: it shows one visitor's basket. `robots.txt` already keeps
 * crawlers out, but a URL that is only disallowed can still be listed from a
 * link elsewhere; `noindex` is what removes it.
 */
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "cart" });
  return { title: t("heading"), robots: { index: false, follow: true } };
}

export default function CartLayout({ children }: { children: ReactNode }) {
  return children;
}
