import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Metadata } from "next";
import { VerifyEmailPanel } from "@/components/verify-email-panel";

/**
 * The page an emailed verification link opens.
 *
 * REACHABLE SIGNED IN OR SIGNED OUT, and deliberately not redirected either way.
 * The link is clicked from a mail client that may or may not carry a session,
 * and bouncing an authenticated visitor to the home page would leave the address
 * permanently unverified — the opposite of what they clicked.
 *
 * Dynamic because the panel reads `?token=` through `useSearchParams`, which
 * suspends. The `<Suspense>` boundary is required by Next for that hook in an
 * otherwise-static tree; without it the build fails rather than degrading.
 */
export const dynamic = "force-dynamic";

interface PageProps {
  readonly params: Promise<{ readonly locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "verifyEmail" });
  return {
    title: t("title"),
    // The URL carries a single-use token. Nothing about it belongs in an index.
    robots: { index: false, follow: false },
  };
}

export default async function VerifyEmailPage({ params }: PageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "verifyEmail" });

  return (
    <div className="mx-auto max-w-md px-6 py-16">
      <h1 className="font-display text-3xl text-ink">{t("title")}</h1>
      <div className="mt-8">
        <Suspense fallback={null}>
          <VerifyEmailPanel />
        </Suspense>
      </div>
    </div>
  );
}
