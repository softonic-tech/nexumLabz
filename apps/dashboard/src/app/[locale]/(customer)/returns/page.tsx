import { getTranslations } from "next-intl/server";
import { createServerApiClient } from "@/lib/api/client";
import { createAccountApi } from "@/lib/account";
import { AccountErrorPanel } from "@/components/account/account-error-panel";
import { ReturnRequestForm } from "@/components/account/return-request-form";
import { requestReturnAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Returns.
 *
 * The list is server-rendered so a customer checking on a request sees it
 * immediately, and the form posts through a server action so the bearer token
 * never reaches the browser — the same split the rest of the account area uses.
 */
export default async function ReturnsPage() {
  const t = await getTranslations("account.returns");
  const account = createAccountApi(await createServerApiClient());

  const page = await account.listReturns();

  if (!page.ok) {
    return <AccountErrorPanel title={t("title")} error={page.error} />;
  }

  return (
    <>
      <header className="page-head">
        <h1>{t("title")}</h1>
        <p className="lede">{t("subtitle")}</p>
      </header>

      <section>
        <h2>{t("requestHeading")}</h2>
        <p className="lede">{t("eligibility")}</p>
        <ReturnRequestForm onSubmit={requestReturnAction} />
      </section>

      <section>
        <h2>{t("listHeading")}</h2>
        {page.data.items.length === 0 ? (
          <p className="lede">{t("empty")}</p>
        ) : (
          <ul className="stack" data-testid="returns-list">
            {page.data.items.map((request) => (
              <li key={request.id}>
                <p>
                  <strong>{request.orderNumber}</strong> — {t(`statuses.${request.status}`)}
                </p>
                <p className="lede">{request.reason}</p>
                {/* Operator-written and intended for the customer, so it is
                    rendered — unlike an API error message, which is not. */}
                {request.adminNote !== null && <p className="lede">{request.adminNote}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
