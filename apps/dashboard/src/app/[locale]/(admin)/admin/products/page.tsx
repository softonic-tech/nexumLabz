import type { Locale, Product } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { listProductSyncStatus, listProducts } from "@/lib/admin/api";
import { resolveSyncStatus } from "@/lib/admin/provider-sync";
import { ProviderSyncBadge } from "@/components/admin/provider-sync-badge";
import {
  Badge,
  EmptyState,
  ErrorState,
  PageHeader,
  TableShell,
  Td,
  Th,
} from "@/components/admin/primitives";

/**
 * The admin catalogue list.
 *
 * Filters live in the URL rather than in component state, and that is a
 * deliberate trade rather than laziness: a filtered view is then linkable,
 * survives a reload, and works with the browser's back button. It also means the
 * page stays a server component — no client-side fetching, no loading spinner,
 * no `useEffect` race between two filter changes.
 *
 * Pagination is CURSOR-based because the API offers nothing else. Under OFFSET,
 * a product created between two page loads makes a row appear twice or vanish
 * entirely; on a catalogue an operator is auditing, that is indistinguishable
 * from a bug in the data.
 */
export default async function AdminProductsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);

  const search = single(query["search"]);
  const status = asStatus(single(query["status"]));
  const cursor = single(query["cursor"]);
  const includeDeleted = single(query["includeDeleted"]) === "true";

  const http = createAdminHttp(await createServerApiClient());

  let page: Awaited<ReturnType<typeof listProducts>>;
  try {
    page = await listProducts(http, {
      ...(search === undefined ? {} : { search }),
      ...(status === undefined ? {} : { status }),
      ...(cursor === undefined ? {} : { cursor }),
      includeDeleted,
      locale,
      limit: 25,
    });
  } catch (cause) {
    return (
      <>
        <PageHeader title="Products" />
        <ErrorState
          title="Products could not be loaded"
          message={cause instanceof Error ? cause.message : "The request failed."}
        />
      </>
    );
  }

  // Fetched separately and allowed to fail: the sync indicator is supplementary,
  // and a missing sync projection must not take the catalogue down with it. A
  // null result renders as UNKNOWN, never as a green "synced" badge that has
  // checked nothing.
  const syncStatuses = await listProductSyncStatus(
    http,
    page.items.map((product) => product.id),
  ).catch(() => null);

  return (
    <>
      <PageHeader
        title="Products"
        description="The catalogue. Prices are shown VAT-inclusive, as the customer sees them."
        actions={
          <Link
            href="/admin/products/new"
            className="rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white"
          >
            New product
          </Link>
        }
      />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="search" className="block text-xs font-medium text-zinc-600">
            Search
          </label>
          <input
            id="search"
            name="search"
            defaultValue={search ?? ""}
            placeholder="Name or SKU"
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </div>

        <div>
          <label htmlFor="status" className="block text-xs font-medium text-zinc-600">
            Status
          </label>
          <select
            id="status"
            name="status"
            defaultValue={status ?? ""}
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            <option value="">All</option>
            <option value="DRAFT">Draft</option>
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </div>

        <label className="flex items-center gap-2 pb-1.5 text-sm">
          <input
            type="checkbox"
            name="includeDeleted"
            value="true"
            defaultChecked={includeDeleted}
          />
          Include deleted
        </label>

        <button
          type="submit"
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
        >
          Apply
        </button>
      </form>

      {page.items.length === 0 ? (
        <EmptyState
          title="No products match these filters."
          description={
            search === undefined && status === undefined
              ? "Create the first product to get started."
              : "Try clearing the search or status filter."
          }
        />
      ) : (
        <TableShell>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Slug</Th>
              <Th>Status</Th>
              <Th>Variants</Th>
              <Th>Price from</Th>
              <Th>Stock</Th>
              <Th>Sync</Th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((product) => (
              <tr key={product.id}>
                <Td>
                  <Link
                    href={`/admin/products/${product.id}`}
                    className="font-medium underline"
                  >
                    {displayName(product, locale)}
                  </Link>
                  {product.deletedAt !== null && (
                    <span className="ml-2">
                      <Badge tone="danger">Deleted</Badge>
                    </span>
                  )}
                </Td>
                <Td>
                  <span className="font-mono text-xs">{product.slug}</span>
                </Td>
                <Td>
                  <Badge tone={product.status === "ACTIVE" ? "positive" : "neutral"}>
                    {product.status}
                  </Badge>
                </Td>
                <Td numeric>{product.variants.length}</Td>
                <Td numeric>{lowestPrice(product, locale)}</Td>
                {/* Availability, not on-hand: stock already inside someone
                    else's in-flight checkout is not available to sell. */}
                <Td numeric>{totalAvailable(product)}</Td>
                <Td>
                  <ProviderSyncBadge
                    status={resolveSyncStatus(product.id, syncStatuses)}
                  />
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {page.hasMore && page.nextCursor !== null && (
        <div className="mt-4">
          <Link
            href={buildPageHref({ search, status, includeDeleted, cursor: page.nextCursor })}
            className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
          >
            Next page
          </Link>
        </div>
      )}
    </>
  );
}

function displayName(product: Product, locale: Locale): string {
  // Falls back to the other locale rather than rendering a blank cell: a
  // product with only Spanish copy is normal mid-translation, and an empty row
  // label is unusable.
  const preferred = product.translations.find(
    (translation) => translation.locale === locale,
  );
  return preferred?.name ?? product.translations[0]?.name ?? product.slug;
}

function lowestPrice(product: Product, locale: Locale): string {
  const active = product.variants.filter((variant) => variant.isActive);
  const considered = active.length > 0 ? active : product.variants;

  const cheapest = considered.reduce<(typeof considered)[number] | undefined>(
    (lowest, variant) =>
      lowest === undefined || variant.price.gross < lowest.price.gross ? variant : lowest,
    undefined,
  );

  if (cheapest === undefined) {
    return "—";
  }

  return formatMoney(cheapest.price.gross, cheapest.price.currency, locale);
}

function totalAvailable(product: Product): number {
  return product.variants.reduce(
    (total, variant) => total + variant.inventory.available,
    0,
  );
}

function buildPageHref(state: {
  search: string | undefined;
  status: string | undefined;
  includeDeleted: boolean;
  cursor: string;
}): string {
  const params = new URLSearchParams();
  if (state.search !== undefined) params.set("search", state.search);
  if (state.status !== undefined) params.set("status", state.status);
  if (state.includeDeleted) params.set("includeDeleted", "true");
  params.set("cursor", state.cursor);
  return `/admin/products?${params.toString()}`;
}

/**
 * A query parameter can legitimately arrive as `string[]` (`?status=A&status=B`).
 * Taking the first rather than casting means a duplicated parameter degrades to
 * a sensible filter instead of reaching the API as "A,B" and 400ing.
 */
function single(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value === undefined || value.length === 0 ? undefined : value;
}

function asStatus(value: string | undefined): "DRAFT" | "ACTIVE" | "ARCHIVED" | undefined {
  return value === "DRAFT" || value === "ACTIVE" || value === "ARCHIVED"
    ? value
    : undefined;
}

function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

export const dynamic = "force-dynamic";
