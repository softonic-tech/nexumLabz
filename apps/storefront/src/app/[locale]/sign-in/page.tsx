import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { redirect } from "@/i18n/navigation";
import { SignInForm } from "@/components/sign-in-form";
import { getSession } from "@/lib/session/server";

/**
 * Storefront sign-in.
 *
 * Dynamic by necessity: it reads the session cookie to bounce an
 * already-signed-in customer, and a statically rendered page would serve the
 * anonymous version to everyone from the CDN.
 */
export const dynamic = "force-dynamic";

interface PageProps {
  readonly params: Promise<{ readonly locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "signIn" });
  return {
    title: t("title"),
    // Never in an index: it is a credential form with nothing to rank for.
    robots: { index: false, follow: true },
  };
}

export default async function SignInPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  // Already signed in: sending them through a login screen they do not need is
  // the behaviour the dashboard's own account link avoids for the same reason.
  const session = await getSession();
  if (session !== null) {
    redirect({ href: "/", locale });
  }

  const t = await getTranslations({ locale, namespace: "signIn" });

  return (
    <div className="mx-auto max-w-md px-6 py-16">
      <h1 className="font-display text-3xl text-ink">{t("title")}</h1>
      <p className="mt-2 text-muted">{t("lede")}</p>
      <SignInForm />
    </div>
  );
}
