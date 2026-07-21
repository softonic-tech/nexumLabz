"use client";

import type { ApiError } from "@/lib/api/errors";
import { ErrorState } from "./states";

/**
 * A page-level failure, with the page's own heading kept above it.
 *
 * Server components cannot use `useTranslations`, and `ErrorState` needs it, so
 * pages need one client wrapper to render a typed failure. Keeping the heading
 * matters: replacing the whole page with a bare red box loses the user's sense
 * of where they are, and "Orders — we couldn't load this" is a far better
 * failure than an unlabelled error.
 */

export interface AccountErrorPanelProps {
  readonly title: string;
  readonly error: ApiError;
}

export function AccountErrorPanel({ title, error }: AccountErrorPanelProps) {
  return (
    <>
      <header className="page-head">
        <h1>{title}</h1>
      </header>
      <ErrorState error={error} />
    </>
  );
}
