import { getTranslations } from "next-intl/server";
import { createServerApiClient } from "@/lib/api/client";
import { createAccountApi } from "@/lib/account";
import { AddressBook } from "@/components/account/address-book";
import { AccountErrorPanel } from "@/components/account/account-error-panel";
import {
  createAddressAction,
  deleteAddressAction,
  updateAddressAction,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function AddressesPage() {
  const t = await getTranslations("account.addresses");
  const account = createAccountApi(await createServerApiClient());

  const addresses = await account.listAddresses();

  if (!addresses.ok) {
    return <AccountErrorPanel title={t("title")} error={addresses.error} />;
  }

  return (
    <>
      <header className="page-head">
        <h1>{t("title")}</h1>
        <p className="lede">{t("subtitle")}</p>
      </header>

      <AddressBook
        addresses={addresses.data}
        onCreate={createAddressAction}
        onUpdate={updateAddressAction}
        onDelete={deleteAddressAction}
      />
    </>
  );
}
