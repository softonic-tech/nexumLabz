import type { ReactNode } from "react";

/**
 * Presentational primitives for the admin surface.
 *
 * Pure display: props in, markup out. No data fetching, no providers, no
 * `use client` — these render inside server components by default, which is the
 * repo convention (`fetch high, render pure`).
 *
 * Styling uses the design tokens declared once in globals.css rather than raw
 * hex values, so a token change propagates instead of needing a grep.
 */

export type Tone = "neutral" | "progress" | "positive" | "warning" | "danger";

const TONE_CLASS: Readonly<Record<Tone, string>> = {
  neutral: "bg-zinc-100 text-zinc-700 ring-zinc-300",
  progress: "bg-sky-50 text-sky-800 ring-sky-300",
  positive: "bg-emerald-50 text-emerald-800 ring-emerald-300",
  warning: "bg-amber-50 text-amber-900 ring-amber-300",
  danger: "bg-red-50 text-red-800 ring-red-300",
};

export interface BadgeProps {
  readonly tone: Tone;
  readonly children: ReactNode;
  /** Rendered as a native tooltip. Used to carry a sync failure reason. */
  readonly title?: string;
}

export function Badge({ tone, children, title }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE_CLASS[tone]}`}
      {...(title === undefined ? {} : { title })}
    >
      {children}
    </span>
  );
}

export interface PageHeaderProps {
  readonly title: string;
  readonly description?: string;
  readonly actions?: ReactNode;
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description !== undefined && (
          <p className="mt-1 text-sm text-zinc-600">{description}</p>
        )}
      </div>
      {actions !== undefined && <div className="flex gap-2">{actions}</div>}
    </header>
  );
}

export interface EmptyStateProps {
  readonly title: string;
  readonly description?: string;
  readonly action?: ReactNode;
}

/**
 * Shown when a list is legitimately empty.
 *
 * Distinct from an error state on purpose: "no products match this filter" and
 * "we could not load products" demand different actions from the operator, and
 * a spinner that silently resolves to nothing conflates them.
 */
export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-lg border border-dashed border-zinc-300 p-10 text-center">
      <p className="text-sm font-medium text-zinc-900">{title}</p>
      {description !== undefined && (
        <p className="mt-1 text-sm text-zinc-600">{description}</p>
      )}
      {action !== undefined && <div className="mt-4">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  readonly title: string;
  readonly message: string;
  /** Quotable to support; ties this screen to one API log line. */
  readonly requestId?: string | null;
}

export function ErrorState({ title, message, requestId }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-900"
    >
      <p className="font-medium">{title}</p>
      <p className="mt-1">{message}</p>
      {requestId !== undefined && requestId !== null && (
        <p className="mt-2 font-mono text-xs text-red-700">Request ID: {requestId}</p>
      )}
    </div>
  );
}

/**
 * A horizontally scrollable table wrapper.
 *
 * The overflow lives on this container rather than on the page, so a wide table
 * never makes the whole document scroll sideways on a narrow viewport.
 */
export function TableShell({ children }: { readonly children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200">
      <table className="w-full min-w-[48rem] border-collapse text-sm">{children}</table>
    </div>
  );
}

export function Th({ children }: { readonly children: ReactNode }) {
  return (
    <th
      scope="col"
      className="border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-left font-medium text-zinc-700"
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  numeric = false,
}: {
  readonly children: ReactNode;
  /**
   * Money and counts are tabular-nums and right-aligned. Proportional digits in
   * a price column make it genuinely hard to compare two figures at a glance.
   */
  readonly numeric?: boolean;
}) {
  return (
    <td
      className={`border-b border-zinc-100 px-3 py-2 ${
        numeric ? "text-right font-mono tabular-nums" : ""
      }`}
    >
      {children}
    </td>
  );
}

export interface FieldProps {
  readonly label: string;
  readonly htmlFor: string;
  readonly hint?: string;
  readonly error?: string | undefined;
  readonly children: ReactNode;
}

/**
 * A labelled form field.
 *
 * The error is wired with `role="alert"` and an id the input references through
 * `aria-describedby`, so a screen reader announces the validation failure rather
 * than leaving a sighted-only red string beside the box.
 */
export function Field({ label, htmlFor, hint, error, children }: FieldProps) {
  return (
    <div className="mb-4">
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-zinc-900">
        {label}
      </label>
      {children}
      {hint !== undefined && error === undefined && (
        <p id={`${htmlFor}-hint`} className="mt-1 text-xs text-zinc-500">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${htmlFor}-error`} role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
