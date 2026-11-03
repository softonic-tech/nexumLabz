"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { discountFailureReasonSchema, type DiscountFailureReason } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { formatMoney } from "@nexum/money";

import { useCart } from "@/components/cart-provider";
import { discountCodeSchema, isApiError } from "@/lib/api";

/**
 * The coupon field.
 *
 * TWO MODES, DRIVEN BY `cart.discountCode` AND NOTHING ELSE. The server owns
 * whether a code is attached; this component never remembers that it "just
 * applied one". Every mutation returns the whole cart, so the applied state is
 * read back from the response rather than optimistically assumed — a code the
 * API accepted and then dropped (an expiry that landed between two requests)
 * cannot linger on screen.
 *
 * WHY THE ERROR HANDLING IS THE HARD PART. Every coupon refusal reaches the
 * browser as the same `ErrorCode`, `VALIDATION_FAILED` — which is correct and
 * useless: "spend EUR 10 more" and "that code expired" are the same response,
 * and one of them is fixable in ten seconds while the other never is. The API
 * therefore attaches a sub-code as the envelope's `reason`, and this component
 * PARSES it through `discountFailureReasonSchema` before mapping it to a
 * translated string. It never renders `reason` (an identifier written for a
 * machine) and never renders `ApiError.message` (untranslated English written
 * for a log line) — the two ways this panel could end up showing the customer a
 * server's internal prose.
 *
 * A reason the schema does not recognise falls back to the generic message on
 * purpose: the enum is free to gain members server-side without a client
 * deploy, and "that did not work" is the only honest thing to say about a
 * refusal whose meaning we do not know.
 */

/**
 * Every refusal the API can name, mapped to a key under `cart.discount`.
 *
 * A total `Record` over the contract's closed enum, so a reason added to
 * `discountFailureReasonSchema` without copy here is a COMPILE error rather
 * than a shopper staring at a generic message that tells them nothing.
 */
const REASON_MESSAGE_KEY = {
  INVALID_CODE: "invalidCode",
  NOT_ACTIVE: "notActive",
  EXPIRED: "expired",
  CURRENCY_MISMATCH: "currencyMismatch",
  BELOW_MINIMUM: "belowMinimum",
  USAGE_LIMIT_REACHED: "usageLimitReached",
  VOLUME_DISCOUNT_ACTIVE: "volumeDiscountActive",
  EMAIL_OFFER_NOT_ELIGIBLE: "emailOfferNotEligible",
} as const satisfies Record<DiscountFailureReason, string>;

export function CartDiscountForm() {
  const t = useTranslations("cart.discount");
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;
  const { cart, applyDiscount, removeDiscount } = useCart();

  const [code, setCode] = useState("");
  const [secondCode, setSecondCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  async function handleApply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Pre-validated against the SAME schema the client would send through, so
    // an empty box or a pasted paragraph never becomes a round trip. The
    // failure is reported as `invalidCode` because that is precisely the answer
    // the server would give: a code it cannot parse is a code it does not have.
    const rawCodes = [...(cart?.discountCodes ?? []), code, secondCode].map((value) => value.trim()).filter(Boolean);
    const parsed = rawCodes.map((value) => discountCodeSchema.safeParse(value));
    if (rawCodes.length === 0 || parsed.some((value) => !value.success)) {
      setErrorKey("invalidCode");
      return;
    }
    const codes = parsed.flatMap((value) => value.success ? [value.data] : []);

    setBusy(true);
    setErrorKey(null);
    try {
      await applyDiscount(codes.length === 1 && codes[0] !== undefined ? codes[0] : codes);
      setCode("");
      setSecondCode("");
    } catch (error: unknown) {
      setErrorKey(messageKeyFor(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    setBusy(true);
    setErrorKey(null);
    try {
      await removeDiscount();
      setCode("");
      setSecondCode("");
    } catch (error: unknown) {
      setErrorKey(messageKeyFor(error));
    } finally {
      setBusy(false);
    }
  }

  const error =
    errorKey === null ? null : (
      <p role="alert" data-testid="cart-discount-error" className="mt-2 text-sm text-red-600">
        {t(errorKey)}
      </p>
    );

  // `cart.discountCode` is the mode switch, and reading it off a non-null cart
  // is what narrows `cart.totals` for the amount below.
  if (cart !== null && cart.discountCode !== null) {
    return (
      <div data-testid="cart-discount-applied">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-muted">{t("label")}</p>
            <p className="truncate font-mono text-ink">
              {t("applied", { code: cart.discountCode })}
              {cart.discountCodes.length > 1 ? <span className="block text-xs text-muted2">{cart.discountCodes.filter((code) => code !== cart.discountCode).join(", ")}</span> : null}
            </p>
          </div>
          <div className="flex items-center gap-4">
            {/* Shown as a deduction, which is what it is: `discountTotal` is a
                positive integer minor amount the server has ALREADY taken out
                of `grandTotal`.

                An ACCEPTED code does not imply a non-zero deduction. A
                FREE_SHIPPING discount contributes exactly ZERO to the subtotal
                (discount-calculator.ts: "no subtotal discount at all"), so
                rendering the amount unconditionally shows "−0,00 €" for a code
                the server accepted — which reads as a coupon that did nothing.
                The cart wire carries `discountCode` and `discountTotal` but NOT
                the discount TYPE, so this cannot claim "free shipping" either;
                it states only what is provably true. */}
            {cart.totals.discountTotal > 0 ? (
              <span className="font-figure text-ink">
                −{formatMoney(cart.totals.discountTotal, cart.totals.currency, locale)}
              </span>
            ) : (
              <span className="text-sm text-muted2">{t("noSubtotalReduction")}</span>
            )}
            <button
              type="button"
              onClick={() => void handleRemove()}
              disabled={busy}
              className="text-sm text-muted2 underline hover:text-ink disabled:opacity-50"
            >
              {t("remove")}
            </button>
          </div>
        </div>
        {cart.discountCodes.length < 2 && (
          <form onSubmit={handleApply} className="mt-4 border-t border-line pt-4">
            <label htmlFor="discount-code-additional" className="block text-sm text-muted">{t("addAnother")}</label>
            <p className="mt-1 text-xs text-muted2">{t("twoCodeHint")}</p>
            <div className="mt-2 flex gap-2">
              <input id="discount-code-additional" type="text" value={code} onChange={(event) => { setCode(event.target.value); setErrorKey(null); }} placeholder={t("placeholder")} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} className="min-w-0 flex-1 rounded border border-line bg-paper px-3 py-2 font-mono text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent" />
              <button type="submit" disabled={busy} className="rounded border border-line px-4 py-2 text-sm font-medium text-ink hover:border-accent disabled:opacity-50">{t("apply")}</button>
            </div>
          </form>
        )}
        {error}
      </div>
    );
  }

  return (
    <form onSubmit={handleApply} data-testid="cart-discount-form" noValidate>
      <label htmlFor="discount-code" className="block text-sm text-muted">
        {t("label")}
      </label>
      <p className="mt-1 text-xs text-muted2">{t("twoCodeHint")}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
          <input id="discount-code" name="discountCode" type="text" value={code} onChange={(e) => { setCode(e.target.value); setErrorKey(null); }} placeholder={t("placeholder")} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} className="min-w-0 rounded border border-line bg-paper px-3 py-2 font-mono text-sm text-ink placeholder:text-muted2 focus:border-accent focus:outline-none" />
          <input id="discount-code-2" name="discountCode2" type="text" aria-label={`${t("label")} 2`} value={secondCode} onChange={(e) => { setSecondCode(e.target.value); setErrorKey(null); }} placeholder={t("placeholder")} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} className="min-w-0 rounded border border-line bg-paper px-3 py-2 font-mono text-sm text-ink placeholder:text-muted2 focus:border-accent focus:outline-none" />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded border border-line px-4 py-2 text-sm font-medium text-ink transition hover:border-accent disabled:opacity-50"
        >
          {t("apply")}
        </button>
      </div>
      {error}
    </form>
  );
}

/**
 * Which translated message a failure deserves.
 *
 * A NON-`ApiError` — a dropped connection, a DNS failure, an aborted fetch —
 * maps to the generic key deliberately: it never reached our exception filter,
 * so we know nothing about the code and must not tell the customer it expired.
 */
function messageKeyFor(error: unknown): string {
  if (!isApiError(error)) return "generic";
  const reason = discountFailureReasonSchema.safeParse(error.reason);
  return reason.success ? REASON_MESSAGE_KEY[reason.data] : "generic";
}
