import { getTranslations } from "next-intl/server";
import { type Locale } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { listDiscounts } from "@/lib/admin/api";
import { DEFAULT_CURRENCY, type AdminDiscount } from "@/lib/admin/schemas";
import {
  formatDate,
  formatValue,
  resolveState,
  STATE_TONE,
} from "@/lib/admin/discount-display";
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
 * The admin coupon list.
 *
 * Same shape as the product list and for the same reasons: the filter lives in
 * the URL so the view is linkable and survives a reload, which keeps this a
 * server component with no client-side fetch; and pagination is CURSOR-based
 * because the API offers nothing else — under OFFSET a code created between two
 * page loads makes a row appear twice or vanish.
 *
 * TRANSLATED, unlike the admin pages that came before it. Every other page under
 * `(admin)` hardcodes English, which contradicts the repo's stated rule that
 * everything user-facing is translated; this one follows the rule rather than
 * propagating the violation, and the existing pages are flagged for a sweep.
 */
export default async function AdminDiscountsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.discounts");

  const cursor = single(query["cursor"]);
  const includeDeleted = single(query["includeDeleted"]) === "true";

  const http = createAdminHttp(await createServerApiClient());

  let page: Awaited<ReturnType<typeof listDiscounts>>;
  try {
    page = await listDiscounts(http, {
      ...(cursor === undefined ? {} : { cursor }),
      includeDeleted,
      limit: 25,
    });
  } catch {
    // The thrown `AdminApiError` carries the API's own English message, which is
    // written for a log. The operator gets the translated one instead; the cause
    // is already on the server's stderr with its request id.
    return (
      <>
        <PageHeader title={t("title")} />
        <ErrorState title={t("loadErrorTitle")} message={t("loadErrorBody")} />
      </>
    );
  }

  /**
   * Defined here rather than at module scope so it closes over `t`: next-intl's
   * translator type is not something a hand-written parameter annotation can
   * restate without either widening it or reaching for `any`.
   */
  function describeWindow(discount: AdminDiscount): string {
    const { startsAt, endsAt } = discount;
    if (startsAt === null && endsAt === null) {
      return t("always");
    }
    if (startsAt !== null && endsAt !== null) {
      return t("between", { from: formatDate(startsAt, locale), until: formatDate(endsAt, locale) });
    }
    if (startsAt !== null) {
      return t("from", { date: formatDate(startsAt, locale) });
    }
    return t("until", { date: endsAt === null ? "" : formatDate(endsAt, locale) });
  }

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Link
            href="/admin/discounts/new"
            className="rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white"
          >
            {t("new")}
          </Link>
        }
      />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 pb-1.5 text-sm">
          <input
            type="checkbox"
            name="includeDeleted"
            value="true"
            defaultChecked={includeDeleted}
          />
          {t("filterIncludeDeleted")}
        </label>

        <button
          type="submit"
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
        >
          {t("filterApply")}
        </button>
      </form>

      {page.items.length === 0 ? (
        <EmptyState title={t("emptyTitle")} description={t("emptyBody")} />
      ) : (
        <TableShell>
          <thead>
            <tr>
              <Th>{t("colCode")}</Th>
              <Th>{t("colType")}</Th>
              <Th>{t("colValue")}</Th>
              <Th>{t("colMinimum")}</Th>
              <Th>{t("colUsage")}</Th>
              <Th>{t("colWindow")}</Th>
              <Th>{t("colState")}</Th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((discount) => {
              const state = resolveState(discount, Date.now());
              return (
                <tr key={discount.id}>
                  <Td>
                    <Link
                      href={`/admin/discounts/${discount.id}`}
                      className="font-mono font-medium underline"
                    >
                      {discount.code}
                    </Link>
                  </Td>
                  <Td>{t(`type.${discount.type}`)}</Td>
                  <Td numeric>{formatValue(discount, locale)}</Td>
                  <Td numeric>
                    {discount.minimumSubtotal === null
                      ? t("noMinimum")
                      : formatMoney(
                          discount.minimumSubtotal,
                          discount.currency ?? DEFAULT_CURRENCY,
                          locale,
                        )}
                  </Td>
                  {/* Usage, not just the cap: an operator managing coupons needs
                      to see how much of a code's allowance is already spent. */}
                  <Td numeric>
                    {discount.maxRedemptions === null
                      ? `${discount.timesRedeemed} / ${t("unlimited")}`
                      : t("usageOf", {
                          used: discount.timesRedeemed,
                          max: discount.maxRedemptions,
                        })}
                  </Td>
                  <Td>{describeWindow(discount)}</Td>
                  <Td>
                    <Badge tone={STATE_TONE[state]}>{t(`state.${state}`)}</Badge>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      )}

      {page.hasMore && page.nextCursor !== null && (
        <div className="mt-4">
          <Link
            href={buildPageHref({ includeDeleted, cursor: page.nextCursor })}
            className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
          >
            {t("nextPage")}
          </Link>
        </div>
      )}
    </>
  );
}

function buildPageHref(state: { includeDeleted: boolean; cursor: string }): string {
  const params = new URLSearchParams();
  if (state.includeDeleted) params.set("includeDeleted", "true");
  params.set("cursor", state.cursor);
  return `/admin/discounts?${params.toString()}`;
}

/**
 * A query parameter can legitimately arrive as `string[]` (`?a=1&a=2`). Taking
 * the first rather than casting means a duplicated parameter degrades to a
 * sensible filter instead of reaching the API as "1,2" and 400ing.
 */
function single(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value === undefined || value.length === 0 ? undefined : value;
}

function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

export const dynamic = "force-dynamic";
