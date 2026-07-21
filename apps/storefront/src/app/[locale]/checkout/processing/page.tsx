import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { CheckoutProcessing } from "@/components/checkout-processing";

/**
 * The TagadaPay hosted checkout returns the browser here.
 *
 * `apps/api` mints this URL — see `CHECKOUT_PROCESSING_PATH` in
 * `payments.service.ts`, which composes it through `@nexum/i18n` so the locale
 * segment matches this app's routing. If this route is ever moved or renamed,
 * that constant moves with it in the same commit: a customer reaches this page
 * with their card already charged, and a 404 at that moment reads as "the
 * payment failed" and produces a second attempt.
 */

/**
 * EXPLICIT, not inferred. The root `[locale]` layout supplies
 * `generateStaticParams`, so every route under it is a prerender candidate, and
 * a prerendered copy of this page would bake in "no order number" — the exact
 * state a real visitor never arrives in. `?order=` is only knowable per request.
 */
export const dynamic = "force-dynamic";

interface ProcessingPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: ProcessingPageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "checkout.processing" });

  return {
    title: t("waiting.title"),
    // Never indexed: the URL carries an order number, and a search result
    // pointing at someone's payment status is a disclosure, not a feature.
    robots: { index: false, follow: false },
  };
}

export default async function CheckoutProcessingPage({
  params,
  searchParams,
}: ProcessingPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "checkout.processing" });

  // `searchParams` values are `string | string[] | undefined` — a repeated
  // `?order=` yields an array. Narrow rather than assert; a malformed link is a
  // missing order, not a crash.
  const raw = (await searchParams)["order"];
  const orderNumber = typeof raw === "string" ? raw.trim() : "";

  if (orderNumber === "") {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20">
        <h1 className="text-3xl font-semibold text-ink">{t("missing.title")}</h1>
        <p className="mt-4 text-muted">{t("missing.body")}</p>
        <Link
          href="/cart"
          className="mt-8 inline-block rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90"
        >
          {t("missing.action")}
        </Link>
      </div>
    );
  }

  return <CheckoutProcessing orderNumber={orderNumber} />;
}
