import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asArray } from "@/lib/messages";

const tierSchema = z.object({ title: z.string(), body: z.string() });

interface AffiliatePageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: AffiliatePageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "affiliate" });
  return { title: t("title") };
}

export default async function AffiliatePage({ params }: AffiliatePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "affiliate" });

  const tiers = asArray(tierSchema, t.raw("tiers"));

  // The platform API has no affiliate module yet, so an unconfigured deployment
  // sends applicants to the contact form — a destination that exists and that a
  // human reads — rather than to a hardcoded URL that may not resolve.
  const signupUrl = process.env.NEXT_PUBLIC_AFFILIATE_SIGNUP_URL ?? null;

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-4xl px-6 py-20">
        <h1
          className="reveal mb-4 text-3xl font-semibold text-ink sm:text-4xl"
          style={{ animationDelay: "0s" }}
        >
          {t("heading")}
        </h1>
        <p
          className="reveal mb-12 max-w-xl text-muted"
          style={{ animationDelay: "0.1s" }}
        >
          {t("intro")}
        </p>

        <div
          className="reveal mb-12 grid grid-cols-1 gap-6 sm:grid-cols-3"
          style={{ animationDelay: "0.2s" }}
        >
          {tiers.map((tier) => (
            <div
              key={tier.title}
              className="rounded-lg border border-line bg-surface p-6"
            >
              <p className="font-mono text-sm font-medium text-accent">
                {tier.title}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                {tier.body}
              </p>
            </div>
          ))}
        </div>

        <div className="reveal" style={{ animationDelay: "0.3s" }}>
          {signupUrl === null ? (
            <Link
              href="/contact"
              className="inline-block rounded-lg bg-accent px-8 py-3 font-medium text-white transition hover:opacity-90"
            >
              {t("apply")}
            </Link>
          ) : (
            <a
              href={signupUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block rounded-lg bg-accent px-8 py-3 font-medium text-white transition hover:opacity-90"
            >
              {t("apply")}
            </a>
          )}
        </div>
      </section>
    </div>
  );
}
