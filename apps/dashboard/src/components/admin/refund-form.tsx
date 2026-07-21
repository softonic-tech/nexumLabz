"use client";

import { useState } from "react";
import { toMinor, type CurrencyCode, type Locale, type RefundReason } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import {
  MONEY_INPUT_MESSAGES,
  formatMinorAsInput,
  parseMajorUnitInput,
} from "@/lib/admin/money-input";
import type { CreateRefundRequest } from "@/lib/admin/schemas";

export interface RefundFormProps {
  readonly currency: CurrencyCode;
  readonly locale: Locale;
  /** grandTotal - refundedTotal, computed by the caller. Display bound only. */
  readonly remainingRefundable: number;
  /**
   * Receives the request body AND the idempotency key to send with it. The key
   * is owned by this component rather than by the caller so its lifecycle —
   * reused across retries of one attempt, rotated after a success — is bound to
   * the form the operator is actually looking at. See `idempotencyKey` below.
   */
  readonly onSubmit: (
    body: CreateRefundRequest,
    idempotencyKey: string,
  ) => Promise<void>;
  /**
   * Seam for tests. Production leaves it unset and gets `crypto.randomUUID`;
   * injecting a counter keeps the idempotency assertions deterministic without
   * stubbing a global.
   */
  readonly generateKey?: () => string;
}

const REASONS: readonly RefundReason[] = [
  "REQUESTED_BY_CUSTOMER",
  "WITHDRAWAL_RIGHT",
  "DAMAGED",
  "DUPLICATE",
  "FRAUDULENT",
  "OTHER",
];

/**
 * Record a refund intent against a settled payment.
 *
 * THREE THINGS THIS FORM DOES NOT DO, each deliberate:
 *
 *  - It does not move money. The API records intent at status PENDING; the order
 *    reaches REFUNDED only when the provider confirms via webhook. The copy says so,
 *    because an operator who believes the refund is done will tell the customer
 *    it is done.
 *  - It does not decide the amount. Leaving the field empty means "the full
 *    remaining balance", resolved SERVER-SIDE — the common case and the one most
 *    likely to be mistyped. Any amount entered is still bounded server-side by
 *    `grandTotal - refundedTotal`; the client-side cap below only stops an
 *    obvious mistake before the round trip.
 *  - It does not mint a fresh idempotency key per click. See below — that detail
 *    is the difference between one refund and three.
 */
export function RefundForm({
  currency,
  locale,
  remainingRefundable,
  onSubmit,
  generateKey,
}: RefundFormProps) {
  const mintKey = generateKey ?? (() => crypto.randomUUID());

  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<RefundReason>("REQUESTED_BY_CUSTOMER");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * The idempotency key for the CURRENT refund attempt (spec §9).
   *
   * Minted once, then held across failures and REUSED on every retry: if the
   * first request actually reached the API and the response was lost to a
   * timeout, the retry replays the stored response instead of issuing a second
   * refund. Generating a new key per click would make each retry a fresh
   * money-creating request — worse than having no key at all, because it looks
   * protected.
   *
   * It rotates only after a SUCCESS, because at that point the next submission
   * is a genuinely different refund (a second partial against the same order).
   * Holding the key across a success would make that second refund silently
   * replay the first one's response and move no money at all.
   */
  const [idempotencyKey, setIdempotencyKey] = useState<string>(mintKey);

  async function handleSubmit(): Promise<void> {
    setError(null);

    const trimmed = amount.trim();
    let parsedAmount: number | undefined;

    if (trimmed.length > 0) {
      const parsed = parseMajorUnitInput(trimmed, currency);
      if (!parsed.ok) {
        setError(MONEY_INPUT_MESSAGES[parsed.error]);
        return;
      }
      if (parsed.value === 0) {
        setError("Enter an amount above zero, or leave the field empty for a full refund.");
        return;
      }
      if (parsed.value > remainingRefundable) {
        setError(
          `That is more than the ${formatMoney(
            toMinor(remainingRefundable),
            currency,
            locale,
          )} still refundable on this order.`,
        );
        return;
      }
      parsedAmount = parsed.value;
    }

    setBusy(true);
    try {
      await onSubmit(
        {
          // Key omitted entirely, not set to undefined: the API's schema is
          // `.strict()`, and "absent" is what means "refund the full balance".
          ...(parsedAmount === undefined ? {} : { amount: parsedAmount }),
          reason,
          ...(note.trim().length === 0 ? {} : { note: note.trim() }),
          restockVariantIds: [],
        },
        idempotencyKey,
      );
      setAmount("");
      setNote("");
      // Success: the next submission is a DIFFERENT refund, so it needs its own
      // key. Reusing this one would replay this response and move no money.
      setIdempotencyKey(mintKey());
    } catch (cause) {
      // Deliberately does NOT rotate the key. A retry of this same attempt must
      // carry the same key so a lost-response timeout replays rather than
      // double-refunds.
      setError(cause instanceof Error ? cause.message : "The refund was not recorded.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <h2 className="text-sm font-semibold">Refund</h2>
      <p className="mt-1 text-sm text-zinc-600">
        Records a refund request. The money moves — and the order status changes —
        only once the provider confirms it.
      </p>
      <p className="mt-1 text-sm text-zinc-600">
        Refundable:{" "}
        <span className="font-mono">
          {formatMoney(toMinor(remainingRefundable), currency, locale)}
        </span>
      </p>

      <label htmlFor="refund-amount" className="mt-3 block text-sm font-medium">
        Amount ({currency})
      </label>
      <input
        id="refund-amount"
        inputMode="decimal"
        value={amount}
        disabled={busy}
        placeholder={formatMinorAsInput(toMinor(remainingRefundable), currency)}
        onChange={(event) => setAmount(event.target.value)}
        className="mt-1 w-40 rounded border border-zinc-300 px-2 py-1.5 font-mono text-sm"
      />
      <p className="mt-1 text-xs text-zinc-500">
        Leave empty to refund the full remaining balance.
      </p>

      <label htmlFor="refund-reason" className="mt-3 block text-sm font-medium">
        Reason
      </label>
      <select
        id="refund-reason"
        value={reason}
        disabled={busy}
        onChange={(event) => setReason(asReason(event.target.value))}
        className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
      >
        {REASONS.map((value) => (
          <option key={value} value={value}>
            {value.replaceAll("_", " ").toLowerCase()}
          </option>
        ))}
      </select>

      <label htmlFor="refund-note" className="mt-3 block text-sm font-medium">
        Note (optional)
      </label>
      <input
        id="refund-note"
        value={note}
        disabled={busy}
        onChange={(event) => setNote(event.target.value)}
        className="mt-1 w-full rounded border border-zinc-300 px-2 py-1.5 text-sm"
      />

      {error !== null && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={busy || remainingRefundable <= 0}
        className="mt-3 rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
      >
        {busy ? "Recording…" : "Record refund"}
      </button>
    </div>
  );
}

function asReason(value: string): RefundReason {
  return REASONS.find((reason) => reason === value) ?? "OTHER";
}
