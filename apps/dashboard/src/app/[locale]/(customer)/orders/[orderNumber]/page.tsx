import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createServerApiClient } from "@/lib/api/client";
import { createAccountApi } from "@/lib/account";
import { OrderDetailView } from "@/components/account/order-detail";
import { AccountErrorPanel } from "@/components/account/account-error-panel";

export const dynamic = "force-dynamic";

interface OrderDetailPageProps {
  /** Next 15 hands route params as a promise. */
  readonly params: Promise<{ readonly orderNumber: string }>;
}

/**
 * One order, in full.
 *
 * A 404 from the API becomes a real Next `notFound()` rather than an error
 * panel. That is deliberate and it matters for privacy: the API returns 404 —
 * never 403 — for an order belonging to someone else, precisely so the response
 * cannot confirm that the order exists. Rendering "you don't have access to
 * this order" here would leak exactly the fact the API refused to reveal, since
 * order numbers are sequential and therefore guessable.
 */
export default async function OrderDetailPage({ params }: OrderDetailPageProps) {
  const { orderNumber } = await params;
  const t = await getTranslations("account.orderDetail");

  const account = createAccountApi(await createServerApiClient());
  const result = await account.getOrder(orderNumber);

  if (!result.ok) {
    if (result.error.code === "NOT_FOUND") {
      notFound();
    }
    return (
      <AccountErrorPanel
        title={t("title", { orderNumber })}
        error={result.error}
      />
    );
  }

  return <OrderDetailView detail={result.data} />;
}
