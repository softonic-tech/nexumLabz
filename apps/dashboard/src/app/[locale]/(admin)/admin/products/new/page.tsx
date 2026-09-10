import { getTranslations } from "next-intl/server";

import { ProductEditor } from "@/components/admin/product-editor";
import { PageTemplate } from "@/components/shell/page-template";
import { DEFAULT_CURRENCY } from "@/lib/admin/schemas";

/**
 * Create a product.
 *
 * A new product is always created as a DRAFT and published as a separate,
 * explicit step. The API enforces this too (publish requires at least one active
 * variant and at least one translation), so the two-step flow is not a UI
 * preference — it is what stops a half-entered product appearing in the
 * storefront the instant someone hits save.
 *
 * THE STORE'S BASE CURRENCY comes from `DEFAULT_CURRENCY`, which is where the
 * assumption and its TODO now live in exactly ONE place: that constant's own
 * note says it belongs in a settings endpoint, and it named this page's former
 * `"EUR" as CurrencyCode` cast as the last duplicate of it. EUR is correct for
 * every current market; a wrong assumption threaded through the form in two
 * spellings would not be.
 */
export default async function NewProductPage() {
  const t = await getTranslations("admin.productForm");

  return (
    <PageTemplate title={t("newTitle")} description={t("newDescription")} width="admin">
      <ProductEditor currency={DEFAULT_CURRENCY} />
    </PageTemplate>
  );
}
