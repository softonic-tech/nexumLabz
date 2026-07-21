import { getTranslations } from "next-intl/server";
import { createServerApiClient } from "@/lib/api/client";
import { createAccountApi } from "@/lib/account";
import { OrderList } from "@/components/account/order-list";
import { AccountErrorPanel } from "@/components/account/account-error-panel";
import { loadMoreOrdersAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Purchase history.
 *
 * The FIRST page is rendered on the server, so the list arrives with content
 * rather than flashing a skeleton and filling in — the customer's own orders are
 * the whole reason they opened this page. Subsequent pages come from a server
 * action, which keeps the bearer token server-side (see `actions.ts`).
 */
export default async function OrdersPage() {
  const t = await getTranslations("account.orders");
  const account = createAccountApi(await createServerApiClient());

  const firstPage = await account.listOrders();

  if (!firstPage.ok) {
    return <AccountErrorPanel title={t("title")} error={firstPage.error} />;
  }

  return (
    <>
      <header className="page-head">
        <h1>{t("title")}</h1>
        <p className="lede">{t("subtitle")}</p>
      </header>

      <OrderList initialPage={firstPage.data} onLoadMore={loadMoreOrdersAction} />
    </>
  );
}
