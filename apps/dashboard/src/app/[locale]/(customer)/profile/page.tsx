import { getTranslations } from "next-intl/server";
import { createServerApiClient } from "@/lib/api/client";
import { createAccountApi } from "@/lib/account";
import { ProfileForm } from "@/components/account/profile-form";
import { AccountErrorPanel } from "@/components/account/account-error-panel";
import { updateProfileAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const t = await getTranslations("account.profile");
  const account = createAccountApi(await createServerApiClient());

  const profile = await account.getProfile();

  if (!profile.ok) {
    return <AccountErrorPanel title={t("title")} error={profile.error} />;
  }

  return (
    <>
      <header className="page-head">
        <h1>{t("title")}</h1>
        <p className="lede">{t("subtitle")}</p>
      </header>

      <div className="card">
        <ProfileForm customer={profile.data} onSave={updateProfileAction} />
      </div>
    </>
  );
}
