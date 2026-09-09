import { getTranslations } from "next-intl/server";
import { jobStateSchema, type Job, type JobState } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { getJobsSummary, listJobs } from "@/lib/admin/api";
import { JOB_STATE_TONE, topicNeedsAttention } from "@/lib/admin/job-display";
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
 * Background jobs — the transactional outbox.
 *
 * Producers commit a row in the same transaction as the change it describes, and
 * a dispatcher drains them. Until this page existed, a stuck catalogue mirror or
 * an undelivered order email was invisible: the producer succeeded, so
 * everything upstream looked healthy.
 *
 * NO PAYLOAD IS SHOWN, and the API does not serve one. Outbox payloads carry live
 * password-reset tokens and raw customer addresses.
 */
export const dynamic = "force-dynamic";

export default async function AdminJobsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.jobs");

  const cursor = single(query["cursor"]);
  const topic = single(query["topic"]);
  const parsedState = jobStateSchema.safeParse(single(query["state"]));
  const state: JobState | undefined = parsedState.success ? parsedState.data : undefined;

  const http = createAdminHttp(await createServerApiClient());

  let page: Awaited<ReturnType<typeof listJobs>>;
  let summary: Awaited<ReturnType<typeof getJobsSummary>>;
  try {
    [page, summary] = await Promise.all([
      listJobs(http, {
        ...(cursor === undefined ? {} : { cursor }),
        ...(state === undefined ? {} : { state }),
        ...(topic === undefined || topic === "" ? {} : { topic }),
        limit: 50,
      }),
      getJobsSummary(http),
    ]);
  } catch (cause) {
    return (
      <>
        <PageHeader title={t("title")} />
        <AdminErrorState cause={cause} title={t("loadErrorTitle")} />
      </>
    );
  }

  const attention = summary.topics.filter(topicNeedsAttention);

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      {attention.length > 0 && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
          <p className="font-medium text-amber-900">{t("attentionTitle")}</p>
          <ul className="mt-2 space-y-1 text-amber-900">
            {attention.map((row) => (
              <li key={row.topic}>
                <span className="font-mono text-xs">{row.topic}</span>{" "}
                {row.unrouted ? (
                  // The most important line on the page: no handler is
                  // registered, so every message on this topic dead-letters
                  // while its producer looks like it worked.
                  <strong>{t("unrouted")}</strong>
                ) : (
                  t("backlog", { dead: row.dead, retrying: row.retrying })
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("topicLabel")}
          <input
            type="search"
            name="topic"
            defaultValue={topic ?? ""}
            placeholder={t("topicPlaceholder")}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          {t("stateLabel")}
          <select
            name="state"
            defaultValue={state ?? ""}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            <option value="">{t("anyState")}</option>
            {jobStateSchema.options.map((value) => (
              <option key={value} value={value}>
                {t(`states.${value}`)}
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
              <Th>{t("columns.created")}</Th>
              <Th>{t("columns.topic")}</Th>
              <Th>{t("columns.state")}</Th>
              <Th>{t("columns.attempts")}</Th>
              <Th>{t("columns.error")}</Th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((job: Job) => (
              <tr key={job.id}>
                <Td>{formatWhen(job.createdAt, locale)}</Td>
                <Td>
                  <span className="font-mono text-xs">{job.topic}</span>
                  {job.unrouted && (
                    <Badge tone="danger">{t("noHandler")}</Badge>
                  )}
                </Td>
                <Td>
                  <Badge tone={JOB_STATE_TONE[job.state]}>{t(`states.${job.state}`)}</Badge>
                </Td>
                <Td>{job.attempts}</Td>
                {/* Handler error text, shown to an OPERATOR on a diagnostics
                    page. It is the only thing that explains why a job is stuck. */}
                <Td>
                  {job.lastError === null ? (
                    "—"
                  ) : (
                    <span title={job.lastError}>{trim(job.lastError)}</span>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {page.hasMore && page.nextCursor !== null && (
        <div className="mt-4">
          <Link
            href={buildPageHref({ state, topic, cursor: page.nextCursor })}
            className="text-sm underline"
          >
            {t("nextPage")}
          </Link>
        </div>
      )}
    </>
  );
}

function formatWhen(iso: string, locale: "es" | "en"): string {
  return new Intl.DateTimeFormat(locale === "es" ? "es-ES" : "en-IE", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

function trim(text: string): string {
  return text.length <= 80 ? text : `${text.slice(0, 79)}…`;
}

function buildPageHref(state: {
  state: JobState | undefined;
  topic: string | undefined;
  cursor: string;
}): string {
  const params = new URLSearchParams();
  if (state.state !== undefined) params.set("state", state.state);
  if (state.topic !== undefined && state.topic !== "") params.set("topic", state.topic);
  params.set("cursor", state.cursor);
  return `/admin/jobs?${params.toString()}`;
}
