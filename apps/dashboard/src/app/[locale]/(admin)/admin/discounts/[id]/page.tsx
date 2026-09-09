import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { getDiscount } from "@/lib/admin/api";
import { AdminApiError } from "@/lib/admin/http";
import { DiscountEditor } from "@/components/admin/discount-editor";
import { Badge, ErrorState, PageHeader } from "@/components/admin/primitives";

/**
 * Edit one discount code.
 *
 * THE 404 BRANCH KEYS ON THE ERROR CODE, not on the HTTP status. `NOT_FOUND` is
 * a member of the platform's closed `ErrorCode` enum and is what the API's
 * exception filter emits for a missing row; the status is a derived projection
 * of it (`ERROR_STATUS` in @nexum/contracts) and a proxy is free to rewrite it.
 * Branching on the code means a 404 produced by an edge cache — which carries no
 * error envelope at all — falls through to the error panel where it belongs,
 * instead of being reported to the operator as "this coupon does not exist".
 *
 * Everything else renders an error panel with TRANSLATED copy. The thrown
 * `AdminApiError.message` is the API's own English, written for a log, and this
 * page never shows it.
 */
export default async function EditDiscountPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations("admin.discounts");

  const http = createAdminHttp(await createServerApiClient());

  let discount: Awaited<ReturnType<typeof getDiscount>>;
  try {
    discount = await getDiscount(http, id);
  } catch (cause) {
    if (cause instanceof AdminApiError && cause.code === "NOT_FOUND") {
      notFound();
    }
    return (
      <>
        <PageHeader title={t("title")} />
        <ErrorState title={t("detailErrorTitle")} message={t("loadErrorBody")} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t("editTitle", { code: discount.code })}
        description={t("editDescription")}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={discount.deletedAt === null ? "positive" : "danger"}>
              {t(discount.deletedAt === null ? "state.ACTIVE" : "state.ARCHIVED")}
            </Badge>
            <Link
              href="/admin/discounts"
              className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
            >
              {t("back")}
            </Link>
          </div>
        }
      />

      {discount.deletedAt !== null && (
        <div className="mb-6 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {t("archivedNotice")}
        </div>
      )}

      {/* Usage, shown before the form: how much of a code's allowance is spent
          is the first thing an operator opening it wants to know, and it is the
          one thing on this screen that is read-only by construction. */}
      <dl className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label={t("stats.timesRedeemed")} value={String(discount.timesRedeemed)} />
        <Stat
          label={t("stats.remaining")}
          value={
            discount.remainingRedemptions === null
              ? t("unlimited")
              : String(discount.remainingRedemptions)
          }
        />
        <Stat label={t("stats.created")} value={discount.createdAt.slice(0, 10)} />
        <Stat label={t("stats.updated")} value={discount.updatedAt.slice(0, 10)} />
      </dl>

      <DiscountEditor discount={discount} />
    </>
  );
}

function Stat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-3">
      <dt className="text-xs font-medium text-zinc-600">{label}</dt>
      <dd className="mt-1 font-mono text-lg tabular-nums">{value}</dd>
    </div>
  );
}

export const dynamic = "force-dynamic";
