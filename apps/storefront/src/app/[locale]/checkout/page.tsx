import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckoutForm } from "@/components/checkout-form";

/**
 * The checkout route.
 *
 * A server component whose only job is locale plumbing and metadata; the form
 * itself is a client component because every part of it is state — the address
 * fields, the shipping quote that re-runs when the destination changes, and the
 * idempotency key that must survive re-renders.
 *
 * `noindex` lives on `generateMetadata` below rather than on a `metadata`
 * export — Next rejects a file that has both, and the title has to be
 * translated, so the async form is the one that can carry either.
 */
interface CheckoutPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: CheckoutPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "checkout.form" });
  // `noindex`: this page reflects one visitor's basket and has nothing to offer
  // a crawler; an indexed checkout URL is a support ticket waiting to happen.
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function CheckoutPage({ params }: CheckoutPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "checkout.form" });

  return (
    <div className="mx-auto max-w-6xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-ink">{t("heading")}</h1>
      <CheckoutForm />
    </div>
  );
}
