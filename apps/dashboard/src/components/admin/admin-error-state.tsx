import { authFailureReasonSchema } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { AdminApiError } from "@/lib/admin/http";
import { ErrorState } from "./primitives";

/**
 * The failure state for an admin page load.
 *
 * IT EXISTS BECAUSE `FORBIDDEN` IS THREE DIFFERENT SITUATIONS. Admin routes
 * require a second factor proved within the last 15 minutes, so a working
 * session goes stale while the operator is simply reading a page. Before this,
 * every admin page caught the failure and rendered `cause.message` — the API's
 * own English ("Two-factor authentication required"), with no way to act on it.
 * Two rules were broken at once: a server-authored message reached an operator,
 * and the one error the API explicitly designed to be ACTIONABLE was shown as a
 * dead end.
 *
 * The distinction cannot come from the code — all three are `FORBIDDEN`. It
 * comes from the envelope's `reason`, parsed against a closed enum so an
 * unrecognised value degrades to the generic failure rather than throwing.
 */

export interface AdminErrorStateProps {
  /** Whatever the page caught. Deliberately `unknown`: it is external data. */
  readonly cause: unknown;
  /** What failed, in the page's own words, e.g. "Products could not be loaded". */
  readonly title: string;
}

export function AdminErrorState({ cause, title }: AdminErrorStateProps) {
  const reason =
    cause instanceof AdminApiError ? authFailureReasonSchema.safeParse(cause.reason) : null;
  const requestId = cause instanceof AdminApiError ? cause.requestId : null;

  if (reason !== null && reason.success && reason.data === "TWO_FACTOR_REQUIRED") {
    return (
      <div
        role="alert"
        className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900"
      >
        <p className="font-medium">Your admin session needs re-verifying</p>
        <p className="mt-1">
          Administration pages require a second factor proved in the last 15 minutes. Sign in
          again with your authenticator code to continue — nothing has been lost.
        </p>
        <Link
          href="/sign-in"
          className="mt-3 inline-block rounded bg-amber-900 px-4 py-2 text-xs font-medium text-white hover:opacity-90"
        >
          Sign in again
        </Link>
      </div>
    );
  }

  if (reason !== null && reason.success && reason.data === "TWO_FACTOR_ENROLMENT_REQUIRED") {
    return (
      <div
        role="alert"
        className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900"
      >
        <p className="font-medium">This account has no second factor enrolled</p>
        <p className="mt-1">
          Administration requires two-factor authentication. Enrol an authenticator app under
          Security, then sign in again.
        </p>
        <Link
          href="/security"
          className="mt-3 inline-block rounded bg-amber-900 px-4 py-2 text-xs font-medium text-white hover:opacity-90"
        >
          Go to Security
        </Link>
      </div>
    );
  }

  // Everything else, including a genuine permission failure, which is a dead end
  // by design: offering "sign in again" there would loop the operator forever.
  // The API's message is NOT rendered — it is written for a log.
  return (
    <ErrorState
      title={title}
      message="The request failed. If it keeps happening, quote the request ID below."
      requestId={requestId}
    />
  );
}
