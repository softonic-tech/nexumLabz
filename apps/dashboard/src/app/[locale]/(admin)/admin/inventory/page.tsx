import { getTranslations } from "next-intl/server";
import { inventoryFilterSchema, type InventoryFilter, type InventoryRow } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { listInventory } from "@/lib/admin/api";
import { AdminErrorState } from "@/components/admin/admin-error-state";
import {
  Badge,
  EmptyState,
  PageHeader,
  TableShell,
  Td,
  Th,
  type Tone,
} from "@/components/admin/primitives";
import { asLocale, resolveStockState, STOCK_TONE, single } from "@/lib/admin/inventory-display";

/**
 * The admin stock list.
 *
 * Same shape as the coupon and product lists: filters live in the URL so the view
 * is linkable and survives a reload, which keeps this a server component with no
 * client-side fetch, and pagination is CURSOR-based because stock rows change
 * under an operator's feet — under OFFSET a restocked variant makes a row appear
 * twice or vanish mid-scan.
 *
 * IT IS READ-ONLY, AND THAT IS DELIBERATE. Adjusting a level and changing a
 * variant's policy are already implemented, guarded and tested behind
 * `/admin/products/variants/:variantId/inventory{,/adjust,/policy}`, so each row
 * links to its variant rather than this page growing a second write path to the
 * same rows.
 */
export const dynamic = "force-dynamic";

export default async function AdminInventoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.inventory");

  const cursor = single(query["cursor"]);
  const search = single(query["search"]);
  // Parsed against the closed enum rather than trusted: `?filter=` is user input
  // straight off the address bar, and an unrecognised value degrades to "all"
  // instead of reaching the API as a validation failure the operator cannot read.
  const parsedFilter = inventoryFilterSchema.safeParse(single(query["filter"]));
  const filter: InventoryFilter = parsedFilter.success ? parsedFilter.data : "all";

  const http = createAdminHttp(await createServerApiClient());

  let page: Awaited<ReturnType<typeof listInventory>>;
  try {
    page = await listInventory(http, {
      ...(cursor === undefined ? {} : { cursor }),
      ...(search === undefined ? {} : { search }),
      filter,
      locale,
      limit: 50,
    });
  } catch (cause) {
    return (
      <>
        <PageHeader title={t("title")} />
        <AdminErrorState cause={cause} title={t("loadErrorTitle")} />
      </>
    );
  }

  const filters: readonly InventoryFilter[] = ["all", "low", "out", "untracked"];

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("searchLabel")}
          <input
            type="search"
            name="search"
            defaultValue={search ?? ""}
            placeholder={t("searchPlaceholder")}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          {t("filterLabel")}
          <select
            name="filter"
            defaultValue={filter}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            {filters.map((value) => (
              <option key={value} value={value}>
                {t(`filters.${value}`)}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          className="rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white"
        >
          {t("apply")}
        </button>
      </form>

      {page.items.length === 0 ? (
        <EmptyState title={t("emptyTitle")} description={t("emptyBody")} />
      ) : (
        <TableShell>
          <thead>
            <tr>
              <Th>{t("columns.sku")}</Th>
              <Th>{t("columns.product")}</Th>
              <Th>{t("columns.state")}</Th>
              <Th>{t("columns.onHand")}</Th>
              <Th>{t("columns.reserved")}</Th>
              <Th>{t("columns.available")}</Th>
              <Th>{t("columns.threshold")}</Th>
            </tr>
          </thead>
          <tbody>
          {page.items.map((row: InventoryRow) => {
            const state = resolveStockState(row);
            return (
              <tr key={row.variantId}>
                <Td>
                  <Link
                    href={`/admin/products/${row.productId}`}
                    className="font-mono text-xs underline"
                  >
                    {row.sku}
                  </Link>
                </Td>
                {/* The slug is the fallback, not a blank cell: a product with no
                    translation in ANY locale is a data defect, and showing the
                    slug makes it identifiable instead of anonymous. */}
                <Td>{row.productName ?? row.productSlug}</Td>
                <Td>
                  <Badge tone={STOCK_TONE[state] satisfies Tone}>{t(`states.${state}`)}</Badge>
                </Td>
                <Td>{row.tracked ? row.onHand : "—"}</Td>
                <Td>{row.tracked ? row.reserved : "—"}</Td>
                <Td>{row.tracked ? row.available : "—"}</Td>
                <Td>{row.tracked ? row.lowStockThreshold : "—"}</Td>
              </tr>
            );
          })}
          </tbody>
        </TableShell>
      )}

      {page.hasMore && page.nextCursor !== null && (
        <div className="mt-4">
          <Link
            href={buildPageHref({ filter, search, cursor: page.nextCursor })}
            className="text-sm underline"
          >
            {t("nextPage")}
          </Link>
        </div>
      )}
    </>
  );
}

/** Carries the active filter and search forward, or paging resets the view. */
function buildPageHref(state: {
  filter: InventoryFilter;
  search: string | undefined;
  cursor: string;
}): string {
  const params = new URLSearchParams();
  if (state.filter !== "all") params.set("filter", state.filter);
  if (state.search !== undefined && state.search !== "") params.set("search", state.search);
  params.set("cursor", state.cursor);
  return `/admin/inventory?${params.toString()}`;
}
