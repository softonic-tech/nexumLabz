import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { redirect } from "@/i18n/navigation";
import { SignUpForm } from "@/components/sign-up-form";
import { getSession } from "@/lib/session/server";

/**
 * Storefront registration.
 *
 * Dynamic by necessity, exactly like `/sign-in`: it reads the session cookie to
 * bounce someone who already has an account, and a statically rendered page
 * would serve the anonymous version to everyone from the CDN.
 */
export const dynamic = "force-dynamic";

interface PageProps {
  readonly params: Promise<{ readonly locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "signUp" });
  return {
    title: t("title"),
    // Never in an index: it is a credential form with nothing to rank for.
    robots: { index: false, follow: true },
  };
}

export default async function SignUpPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  // Already signed in: there is nothing here for them, and registering a second
  // account from an authenticated session is never what was meant.
  const session = await getSession();
  if (session !== null) {
    redirect({ href: "/", locale });
  }

  const t = await getTranslations({ locale, namespace: "signUp" });

  return (
    <div className="mx-auto max-w-md px-6 py-16">
      <h1 className="font-display text-3xl text-ink">{t("title")}</h1>
      <p className="mt-2 text-muted">{t("lede")}</p>
      <SignUpForm />
    </div>
  );
}
