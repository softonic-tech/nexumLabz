import { notFound } from "next/navigation";
import type { CurrencyCode, Locale } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { getProduct, listProductSyncStatus } from "@/lib/admin/api";
import { AdminApiError } from "@/lib/admin/http";
import { resolveSyncStatus } from "@/lib/admin/provider-sync";
import { ProductEditor } from "@/components/admin/product-editor";
import { ProductMediaManager } from "@/components/admin/product-media-manager";
import {
  addProductMediaAction,
  createMediaUploadUrlAction,
  removeProductMediaAction,
} from "@/lib/admin/actions";
import { ProviderSyncBadge } from "@/components/admin/provider-sync-badge";
import {
  Badge,
  PageHeader,
  TableShell,
  Td,
  Th,
} from "@/components/admin/primitives";
import { AdminErrorState } from "@/components/admin/admin-error-state";

/**
 * Edit one product.
 *
 * The variant table below the form is READ-ONLY on purpose. Each variant carries
 * an optimistic-concurrency `version` and is written through its own endpoint,
 * so editing several at once through this form would need per-row version
 * tracking and per-row conflict handling — and a stale write would silently lose
 * one operator's price change. Per-variant editing is a separate surface
 * (followUps); showing the live values here without pretending they are editable
 * is the honest intermediate state.
 */
export default async function EditProductPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale: rawLocale, id } = await params;
  const locale = asLocale(rawLocale);

  const http = createAdminHttp(await createServerApiClient());

  let product: Awaited<ReturnType<typeof getProduct>>;
  try {
    product = await getProduct(http, id);
  } catch (cause) {
    // A missing product is a 404, not an error panel — the operator followed a
    // stale link or the product was purged.
    if (cause instanceof AdminApiError && cause.status === 404) {
      notFound();
    }
    return (
      <>
        <PageHeader title="Product" />
        <AdminErrorState cause={cause} title="This product could not be loaded" />
      </>
    );
  }

  const syncStatuses = await listProductSyncStatus(http, [product.id]).catch(() => null);
  const currency = product.variants[0]?.price.currency ?? ("EUR" as CurrencyCode);

  return (
    <>
      <PageHeader
        title={displayName(product.translations, locale, product.slug)}
        description={`Slug: ${product.slug}`}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={product.status === "ACTIVE" ? "positive" : "neutral"}>
              {product.status}
            </Badge>
            <ProviderSyncBadge status={resolveSyncStatus(product.id, syncStatuses)} />
          </div>
        }
      />

      {product.deletedAt !== null && (
        <div className="mb-6 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This product is deleted and hidden from the storefront. Existing orders
          keep their record of it.
        </div>
      )}

      {/* The images manager goes INTO the form, at the top of its main column,
          so editing a product looks like creating one. It stays a page-level
          concern to construct because it binds actions to an existing id. */}
      <ProductEditor
        product={product}
        currency={currency}
        mediaSlot={
          <ProductMediaManager
            productId={product.id}
            media={product.media}
            onRequestUpload={createMediaUploadUrlAction}
            onAttach={addProductMediaAction}
            onRemove={removeProductMediaAction}
          />
        }
      />

      <section className="mt-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Variants &amp; inventory
        </h2>
        <TableShell>
          <thead>
            <tr>
              <Th>SKU</Th>
              <Th>Price (incl. VAT)</Th>
              <Th>Net</Th>
              <Th>Tax</Th>
              <Th>Available</Th>
              <Th>On hand</Th>
              <Th>Reserved</Th>
              <Th>Active</Th>
              <Th>Version</Th>
            </tr>
          </thead>
          <tbody>
            {product.variants.map((variant) => (
              <tr key={variant.id}>
                <Td>
                  <span className="font-mono text-xs">{variant.sku}</span>
                </Td>
                <Td numeric>
                  {formatMoney(variant.price.gross, variant.price.currency, locale)}
                </Td>
                {/* Net and tax are DERIVED server-side by @nexum/money's
                    splitGross and constrained by a DB CHECK that
                    net + tax = gross. Shown, never edited. */}
                <Td numeric>
                  {formatMoney(variant.price.net, variant.price.currency, locale)}
                </Td>
                <Td numeric>
                  {formatMoney(variant.price.tax, variant.price.currency, locale)}
                </Td>
                <Td numeric>{variant.inventory.available}</Td>
                <Td numeric>{variant.inventory.onHand}</Td>
                <Td numeric>{variant.inventory.reserved}</Td>
                <Td>{variant.isActive ? "Yes" : "No"}</Td>
                <Td numeric>{variant.version}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
        <p className="mt-2 text-xs text-zinc-500">
          Variant pricing and stock are edited per variant, so a concurrent change
          by another operator is rejected rather than silently overwritten.
        </p>
      </section>
    </>
  );
}

function displayName(
  translations: readonly { locale: string; name: string }[],
  locale: Locale,
  fallback: string,
): string {
  return (
    translations.find((translation) => translation.locale === locale)?.name ??
    translations[0]?.name ??
    fallback
  );
}

function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

export const dynamic = "force-dynamic";
