import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { DiscountEditor } from "@/components/admin/discount-editor";
import { PageHeader } from "@/components/admin/primitives";

/**
 * Create a discount code.
 *
 * A server component that renders one client boundary, exactly like the product
 * create page: nothing here needs state, and keeping the page on the server
 * means the admin copy never enters a customer's bundle.
 *
 * There is no currency prop. A discount's `currency` is a RESTRICTION — null
 * means "applies in any currency" — not the store's base currency, so the form
 * owns that field and falls back to `DEFAULT_CURRENCY` only to decide how many
 * decimals an amount is entered with.
 */
export default async function NewDiscountPage() {
  const t = await getTranslations("admin.discounts");

  return (
    <>
      <PageHeader
        title={t("newTitle")}
        description={t("newDescription")}
        actions={
          <Link
            href="/admin/discounts"
            className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
          >
            {t("back")}
          </Link>
        }
      />
      <DiscountEditor />
    </>
  );
}

export const dynamic = "force-dynamic";
