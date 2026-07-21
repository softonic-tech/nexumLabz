import type { CurrencyCode } from "@nexum/contracts";
import { ProductEditor } from "@/components/admin/product-editor";
import { PageHeader } from "@/components/admin/primitives";

/**
 * Create a product.
 *
 * A new product is always created as a DRAFT and published as a separate,
 * explicit step. The API enforces this too (publish requires at least one active
 * variant and at least one translation), so the two-step flow is not a UI
 * preference — it is what stops a half-entered product appearing in the
 * storefront the instant someone hits save.
 */
export default function NewProductPage() {
  return (
    <>
      <PageHeader
        title="New product"
        description="Created as a draft. Publish it once the copy and pricing are right."
      />
      {/* TODO (followUps): the store's base currency belongs in a settings
          endpoint rather than being fixed here. EUR is correct for every
          current market, and hardcoding it in ONE place beats threading a
          wrong assumption through the form. */}
      <ProductEditor currency={"EUR" as CurrencyCode} />
    </>
  );
}
