import { getTranslations } from "next-intl/server";
import { PasswordForm } from "@/components/account/password-form";
import { changePasswordAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Security settings.
 *
 * Password change only, for now. Session listing (`GET /auth/sessions`) and TOTP
 * enrolment are auth-shell surfaces that mount alongside this one — see
 * followUps; they are deliberately not stubbed here, because an empty "Devices"
 * heading reads as a broken feature rather than an absent one.
 */
export default async function SecurityPage() {
  const t = await getTranslations("account.security");

  return (
    <>
      <header className="page-head">
        <h1>{t("title")}</h1>
        <p className="lede">{t("subtitle")}</p>
      </header>

      <div className="card">
        <h2 className="card__title">{t("passwordTitle")}</h2>
        <PasswordForm onSubmit={changePasswordAction} />
      </div>
    </>
  );
}
