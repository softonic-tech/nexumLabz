"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";
import {
  OrderNotFoundError,
  fetchOrderPaymentStatus,
  type OrderPaymentStatus,
} from "@/lib/api/order-status";
import { readChosenServicePoint, type ChosenServicePoint } from "@/lib/shipping/chosen-point";
import { reportConfirmedPurchase } from "@/lib/analytics/trackers";

/**
 * The screen a customer lands on after the hosted Whop checkout.
 *
 * IT DELIBERATELY DOES NOT SAY "THANK YOU, PAID". The return URL is just a URL:
 * anyone can type it, and the payment provider redirects the browser before our
 * webhook has necessarily arrived. An order becomes PAID only when a
 * signature-verified webhook whose reported amount matches our own ledger says
 * so. So this component asks the API, on a timer, and reports whatever the API
 * actually knows — including "we are still waiting" and "the amount did not
 * match".
 */

/** Three seconds: fast enough to feel live, slow enough not to be a load test. */
const POLL_INTERVAL_MS = 3_000;

/**
 * Three minutes. Past this the honest answer is "we are still processing, we
 * will email you" — a page that spins forever teaches customers to pay twice.
 */
const POLL_TIMEOUT_MS = 180_000;

type Outcome = "polling" | "settled" | "timedOut" | "notFound";

interface CheckoutProcessingProps {
  /** The order number carried on the return URL (`?order=NX-2026-000123`). */
  readonly orderNumber: string;
}

export function CheckoutProcessing({ orderNumber }: CheckoutProcessingProps) {
  const t = useTranslations("checkout.processing");
  const { reset } = useCart();
  const [status, setStatus] = useState<OrderPaymentStatus | null>(null);
  const [outcome, setOutcome] = useState<Outcome>("polling");
  // The pickup point this tab chose for THIS order, if any. Read after mount:
  // `sessionStorage` does not exist during the server render.
  const [servicePoint, setServicePoint] = useState<ChosenServicePoint | null>(null);

  useEffect(() => {
    setServicePoint(readChosenServicePoint(orderNumber));
  }, [orderNumber]);

  useEffect(() => {
    const controller = new AbortController();
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function tick(): Promise<void> {
      try {
        const next = await fetchOrderPaymentStatus(orderNumber, {
          signal: controller.signal,
        });

        if (cancelled) return;
        setStatus(next);

        // BOTH FLAGS, and the `isPaid` half is the one that matters. The API's
        // `isTerminal` answers "can this value still change on its own?", and
        // PAID is legitimately NOT terminal by that definition — it goes on to
        // FULFILLING and SHIPPED. Waiting for terminality alone would leave a
        // successfully paid customer staring at a spinner until it timed out.
        if (next.isPaid || next.isTerminal) {
          // Only a PAID order is a purchase; reported once per order.
          if (next.isPaid) reportConfirmedPurchase(orderNumber);
          setOutcome("settled");
          return;
        }
      } catch (error) {
        if (cancelled) return;

        // A 404 is an answer, not a hiccup: this order number does not exist,
        // and no amount of retrying will conjure it.
        if (error instanceof OrderNotFoundError) {
          setOutcome("notFound");
          return;
        }

        // Anything else — a network blip, a deploy, a 502 — is transient by
        // assumption and retried until the deadline. Giving up on the first
        // failed poll would report "not paid" for an order that settled fine.
      }

      if (cancelled) return;

      if (Date.now() >= deadline) {
        setOutcome("timedOut");
        return;
      }

      timer = setTimeout(() => {
        void tick();
      }, POLL_INTERVAL_MS);
    }

    void tick();

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [orderNumber]);

  const isPaid = outcome === "settled" && status !== null && status.isPaid;

  // Drop the guest cart token ONLY once payment is confirmed. Checkout converted
  // that cart into an order server-side, so the token now names something the
  // customer can never add to again — and leaving it in the cookie is why a
  // header badge would keep counting items that have already been bought.
  //
  // Confirmed, not "redirect happened": an abandoned payment must leave the
  // basket intact, which is the whole reason this lives here and not in the
  // checkout form.
  useEffect(() => {
    if (isPaid) reset();
  }, [isPaid, reset]);

  const isMismatch =
    outcome === "settled" && status !== null && status.status === "PAYMENT_MISMATCH";
  const isFailed = outcome === "settled" && !isPaid && !isMismatch;

  return (
    <div
      className="mx-auto max-w-2xl px-6 py-20"
      data-testid="checkout-processing"
      data-outcome={outcome}
      data-order-status={status?.status ?? ""}
    >
      <p className="font-mono text-xs uppercase tracking-widest text-muted2">
        {t("reference")} <span className="text-ink">{orderNumber}</span>
      </p>

      {/* One live region for every phase, so a screen reader announces the
          transition from "waiting" to the outcome instead of silently swapping
          the document out from under the user. */}
      <div role="status" aria-live="polite" className="mt-6">
        {outcome === "polling" && (
          <>
            <h1 className="text-3xl font-semibold text-ink">{t("waiting.title")}</h1>
            <p className="mt-4 text-muted">{t("waiting.body")}</p>
            <p className="mt-2 text-sm text-muted2">{t("waiting.doNotClose")}</p>
          </>
        )}

        {isPaid && (
          <>
            <h1 className="text-3xl font-semibold text-ink">{t("paid.title")}</h1>
            <p className="mt-4 text-muted">{t("paid.body")}</p>
          </>
        )}

        {isMismatch && (
          <>
            <h1 className="text-3xl font-semibold text-ink">{t("mismatch.title")}</h1>
            <p className="mt-4 text-muted">{t("mismatch.body")}</p>
          </>
        )}

        {isFailed && (
          <>
            <h1 className="text-3xl font-semibold text-ink">{t("failed.title")}</h1>
            <p className="mt-4 text-muted">{t("failed.body")}</p>
          </>
        )}

        {outcome === "timedOut" && (
          <>
            <h1 className="text-3xl font-semibold text-ink">{t("timedOut.title")}</h1>
            <p className="mt-4 text-muted">{t("timedOut.body")}</p>
          </>
        )}

        {outcome === "notFound" && (
          <>
            <h1 className="text-3xl font-semibold text-ink">{t("notFound.title")}</h1>
            <p className="mt-4 text-muted">{t("notFound.body")}</p>
          </>
        )}
      </div>

      {/* Shown whatever the payment outcome: it is what the customer chose,
          not a claim about the order's state. Hidden on "not found", where
          there is no order to attach it to. */}
      {servicePoint !== null && outcome !== "notFound" && (
        <section
          className="mt-8 rounded border border-line bg-surface p-4"
          data-testid="checkout-service-point"
        >
          <h2 className="font-mono text-xs uppercase tracking-widest text-muted2">
            {t("servicePoint.heading")}
          </h2>
          <p className="mt-2 font-semibold text-ink">{servicePoint.name}</p>
          <p className="text-sm text-muted">{servicePoint.address}</p>
        </section>
      )}

      <div className="mt-10 flex flex-wrap gap-3">
        <Link
          href="/products"
          className="rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90"
        >
          {t("continueShopping")}
        </Link>
        {/* Support is reachable from EVERY non-paid outcome, including the one
            where we are still waiting: a customer whose card was charged needs
            somewhere to go that is not the back button. */}
        {!isPaid && (
          <Link
            href="/contact"
            className="rounded border border-line px-6 py-3 text-sm font-medium text-ink hover:border-accent"
          >
            {t("contactSupport")}
          </Link>
        )}
      </div>
    </div>
  );
}
