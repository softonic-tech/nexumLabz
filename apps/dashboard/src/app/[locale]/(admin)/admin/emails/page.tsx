import { getTranslations } from "next-intl/server";
import { emailStatusSchema, type EmailEvent, type EmailStatus } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { listEmailEvents } from "@/lib/admin/api";
import { EMAIL_STATUS_TONE, isPending } from "@/lib/admin/email-display";
import { asLocale, single } from "@/lib/admin/inventory-display";
import { AdminErrorState } from "@/components/admin/admin-error-state";
import {
  Badge,
  EmptyState,
  PageHeader,
  TableShell,
  Td,
  Th,
} from "@/components/admin/primitives";

/**
 * The delivery log.
 *
 * One row per send, with the provider-side outcome. This is the first question
 * support ever asks — "did the confirmation actually go out?" — and until now
 * the only way to answer it was to read the API's logs.
 *
 * Filters live in the URL so a view is linkable, and pagination is cursor-based
 * because rows are written continuously: under OFFSET a mail sent between two
 * page loads makes a row appear twice or vanish.
 */
export const dynamic = "force-dynamic";

export default async function AdminEmailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.emails");

  const cursor = single(query["cursor"]);
  const recipient = single(query["recipient"]);
  // Parsed against the closed enum: `?status=` is user input off the address
  // bar, and an unrecognised value must degrade to "no filter" rather than
  // reaching the API as a validation failure the operator cannot read.
  const parsedStatus = emailStatusSchema.safeParse(single(query["status"]));
  const status: EmailStatus | undefined = parsedStatus.success ? parsedStatus.data : undefined;

  const http = createAdminHttp(await createServerApiClient());

  let page: Awaited<ReturnType<typeof listEmailEvents>>;
  try {
    page = await listEmailEvents(http, {
      ...(cursor === undefined ? {} : { cursor }),
      ...(status === undefined ? {} : { status }),
      ...(recipient === undefined || recipient === "" ? {} : { recipient }),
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

  const statuses = emailStatusSchema.options;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("recipientLabel")}
          <input
            type="search"
            name="recipient"
            defaultValue={recipient ?? ""}
            placeholder={t("recipientPlaceholder")}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          {t("statusLabel")}
          <select
            name="status"
            defaultValue={status ?? ""}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            <option value="">{t("anyStatus")}</option>
            {statuses.map((value) => (
              <option key={value} value={value}>
                {t(`statuses.${value}`)}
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
              <Th>{t("columns.sentAt")}</Th>
              <Th>{t("columns.recipient")}</Th>
              <Th>{t("columns.template")}</Th>
              <Th>{t("columns.status")}</Th>
              <Th>{t("columns.attempts")}</Th>
              <Th>{t("columns.error")}</Th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((event: EmailEvent) => (
              <tr key={event.id}>
                <Td>{formatWhen(event, locale)}</Td>
                <Td>{event.recipient}</Td>
                <Td>
                  <span className="font-mono text-xs">{event.templateKey}</span>
                </Td>
                <Td>
                  <Badge tone={EMAIL_STATUS_TONE[event.status]}>
                    {t(`statuses.${event.status}`)}
                  </Badge>
                  {isPending(event.status) && (
                    <span className="ml-2 text-xs text-zinc-500">{t("awaitingProvider")}</span>
                  )}
                </Td>
                <Td>{event.attempts}</Td>
                {/* The provider's own failure text, shown to an OPERATOR on a
                    diagnostics page. It is not customer-facing copy, and it is
                    the only thing that explains a bounce — truncated because the
                    column allows 1000 characters. */}
                <Td>
                  {event.error === null ? "—" : <span title={event.error}>{trim(event.error)}</span>}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {page.hasMore && page.nextCursor !== null && (
        <div className="mt-4">
          <Link
            href={buildPageHref({ status, recipient, cursor: page.nextCursor })}
            className="text-sm underline"
          >
            {t("nextPage")}
          </Link>
        </div>
      )}
    </>
  );
}

/** Sent time when there is one, otherwise when the row was created. */
function formatWhen(event: EmailEvent, locale: "es" | "en"): string {
  const iso = event.sentAt ?? event.createdAt;
  return new Intl.DateTimeFormat(locale === "es" ? "es-ES" : "en-IE", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

function trim(text: string): string {
  return text.length <= 80 ? text : `${text.slice(0, 79)}…`;
}

/** Carries the active filters forward, or paging resets the view. */
function buildPageHref(state: {
  status: EmailStatus | undefined;
  recipient: string | undefined;
  cursor: string;
}): string {
  const params = new URLSearchParams();
  if (state.status !== undefined) params.set("status", state.status);
  if (state.recipient !== undefined && state.recipient !== "") {
    params.set("recipient", state.recipient);
  }
  params.set("cursor", state.cursor);
  return `/admin/emails?${params.toString()}`;
}
