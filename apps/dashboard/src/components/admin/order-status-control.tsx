"use client";

import { useState } from "react";
import type { OrderStatus } from "@nexum/contracts";
import { adminTransitionOptions } from "@/lib/admin/order-status";

export interface OrderStatusControlProps {
  readonly current: OrderStatus;
  readonly onTransition: (status: OrderStatus, note: string | undefined) => Promise<void>;
}

/**
 * The operator's lifecycle control for one order.
 *
 * The option list comes from `adminTransitionOptions`, which intersects the
 * state machine's legal-transition table (imported from @nexum/contracts, shared
 * with the API) against the set an operator may assign by hand. Both halves
 * matter: offering an illegal move guarantees a 409, and offering PAID would let
 * a staff session forge the answer to "did the money arrive".
 *
 * When the intersection is empty the control RENDERS NOTHING rather than a
 * disabled dropdown. A greyed-out control invites an operator to go hunting for
 * the permission that would enable it; there is no such permission.
 */
export function OrderStatusControl({ current, onTransition }: OrderStatusControlProps) {
  const options = adminTransitionOptions(current);
  const [selected, setSelected] = useState<OrderStatus | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (options.length === 0) {
    return (
      <p className="text-sm text-zinc-600" data-testid="no-transitions">
        No status changes are available from <strong>{current}</strong>.
      </p>
    );
  }

  async function handleApply(): Promise<void> {
    if (selected === "") {
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await onTransition(selected, note.trim().length === 0 ? undefined : note.trim());
      setSelected("");
      setNote("");
    } catch (cause) {
      // The API is the enforcement point and can still refuse — a concurrent
      // edit may have moved the order since this page rendered. Show its reason
      // rather than a generic failure.
      setError(
        cause instanceof Error ? cause.message : "The status could not be changed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <label htmlFor="order-status" className="block text-sm font-medium">
        Change status
      </label>
      <select
        id="order-status"
        value={selected}
        disabled={busy}
        onChange={(event) => setSelected(asStatus(event.target.value, options))}
        className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
      >
        <option value="">Select a status…</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>

      <label htmlFor="order-status-note" className="mt-3 block text-sm font-medium">
        Internal note (optional)
      </label>
      <input
        id="order-status-note"
        value={note}
        disabled={busy}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Recorded on the order timeline, not shown to the customer"
        className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
      />

      {error !== null && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={handleApply}
        disabled={selected === "" || busy}
        className="mt-3 rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
      >
        {busy ? "Applying…" : "Apply"}
      </button>
    </div>
  );
}

/**
 * Narrow the select's `string` value against the options actually offered.
 *
 * A cast would let a tampered DOM value (or a renamed option) reach the request
 * body as an arbitrary string. The server rejects it either way — this keeps the
 * client's own types honest rather than pretending a `string` is an OrderStatus.
 */
function asStatus(value: string, options: readonly OrderStatus[]): OrderStatus | "" {
  return options.find((option) => option === value) ?? "";
}
