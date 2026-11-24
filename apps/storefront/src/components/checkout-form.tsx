"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  fulfilmentFailureReasonSchema,
  discountFailureReasonSchema,
  SHIPPING_HOUSE_NUMBER_MAX,
  type ErrorCode,
  type FulfilmentFailureReason,
  type Locale,
  type ServicePoint,
  type ShippingOptionDto,
} from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { add, formatMoney, subtract, ZERO, type Minor } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";
import { CartDiscountForm } from "@/components/cart-discount-form";
import { ServicePointPicker } from "@/components/service-point-picker";
import { pickLocaleText } from "@/lib/catalog/view";
import {
  fetchShippingQuote,
  isApiError,
  newIdempotencyKey,
  startCheckout,
} from "@/lib/api";
import { countryOptions } from "@/lib/countries";
import { TERMS_VERSION } from "@/lib/legal";
import { rememberChosenServicePoint } from "@/lib/shipping/chosen-point";
import { cartItems, collectAdAttribution, rememberPendingPurchase, trackEvent } from "@/lib/analytics/trackers";
import { useTrackCartOnce } from "@/lib/analytics/use-track-cart";
import { collectTrafficSignals } from "@/lib/analytics/traffic";

/**
 * Checkout: the last page we own before the customer is on the payment
 * provider's domain.
 *
 * WHAT THIS FORM CANNOT DO, and it is the important half:
 *
 *  * IT CANNOT NAME A PRICE. Not a subtotal, not a shipping cost, not a total.
 *    `createCheckoutSessionSchema` has no amount field, so the grand total is
 *    recomputed server-side from live variants, tax rules and the chosen rate.
 *    The figures rendered below come from the cart the server computed; they are
 *    displayed, never submitted.
 *  * IT CANNOT INVENT A SHIPPING METHOD. `shippingMethodId` is a `shipping_rate`
 *    row id, obtainable only from `POST /v1/shipping/quote`. That is why the
 *    method list is empty until a country is chosen, and why a quote is
 *    re-requested whenever the destination changes: a rate priced for Spain must
 *    not survive a switch to Germany.
 *  * IT CANNOT CONFIRM A PAYMENT. `startCheckout` returns a hosted `checkoutUrl`
 *    and this page hands the browser to it. An order becomes PAID only via a
 *    signature-verified webhook; the return screen polls.
 *
 * ADDRESS NULLS ARE EXPLICIT. `addressFieldsSchema` declares `company`, `line2`,
 * `region` and `phone` as `.nullable()`, not `.nullish()`, so those keys are
 * REQUIRED and an omitted one is a validation failure. Empty inputs are
 * therefore converted to `null` on submit rather than sent as `""`.
 */

/** Debounce on the destination fields before spending a shipping quote. */
const QUOTE_DEBOUNCE_MS = 400;

/** API error codes, mapped to a key under `checkout.form.errors`. */
const CHECKOUT_ERROR_KEY = {
  VALIDATION_FAILED: "validation",
  OUT_OF_STOCK: "outOfStock",
  PRICE_CHANGED: "priceChanged",
  RATE_LIMITED: "rateLimited",
  PAYMENT_FAILED: "payment",
  CONFLICT: "conflict",
  ILLEGAL_STATE_TRANSITION: "conflict",
  IDEMPOTENCY_KEY_REUSED: "conflict",
  NOT_FOUND: "generic",
  FORBIDDEN: "generic",
  UNAUTHENTICATED: "generic",
  INTERNAL_ERROR: "generic",
} as const satisfies Record<ErrorCode, string>;

/**
 * The envelope's `reason` for a fulfilment refusal (Sendcloud spec §3.3),
 * mapped to a key under `checkout.form.errors`. A TOTAL record: a new reason in
 * `fulfilmentFailureReasonSchema` is a compile error here, not a blank alert.
 * Checked BEFORE the coarse code, which cannot tell "pick a point" from "that
 * point just closed". The label/cancel reasons never reach checkout; they map
 * to the generic message rather than to nothing.
 */
const FULFILMENT_ERROR_KEY = {
  SERVICE_POINT_REQUIRED: "servicePointRequired",
  SERVICE_POINT_NOT_ALLOWED: "servicePointNotAllowed",
  SERVICE_POINT_UNAVAILABLE: "servicePointUnavailable",
  FULFILMENT_NOT_CONFIGURED: "servicePointUnavailable",
  VENDOR_UNAVAILABLE: "servicePointUnavailable",
  VENDOR_REJECTED: "generic",
  CANCEL_REJECTED: "generic",
  LABEL_NOT_AVAILABLE: "generic",
} as const satisfies Record<FulfilmentFailureReason, string>;

type QuoteState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "unserved" }
  | { readonly kind: "options"; readonly options: readonly ShippingOptionDto[] }
  | { readonly kind: "failed" };

export function CheckoutForm() {
  const t = useTranslations("checkout.form");
  // Reused rather than duplicated into `checkout.form`: the cart panel and this
  // summary must say the SAME thing about a zero-deduction code.
  const tDiscount = useTranslations("cart.discount");
  const tPromo = useTranslations("promo");
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;
  const { cart } = useCart();
  // begin_checkout: the shopper opened checkout with something in the basket.
  useTrackCartOnce("begin_checkout", true, cart);

  const countries = useMemo(() => countryOptions(locale), [locale]);

  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [company, setCompany] = useState("");
  const [line1, setLine1] = useState("");
  const [houseNumber, setHouseNumber] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("");
  const [region, setRegion] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [phone, setPhone] = useState("");
  const [vatNumber, setVatNumber] = useState("");
  // Pre-ticked at the client's request (November 2026); unticking still blocks submission.
  const [acceptedTerms, setAcceptedTerms] = useState(true);

  const [quote, setQuote] = useState<QuoteState>({ kind: "idle" });
  const [shippingMethodId, setShippingMethodId] = useState<string | null>(null);
  /**
   * The pickup point for a SERVICE_POINT method, or null. The whole point, not
   * just its id: the processing page shows its name and address after the
   * payment round trip (`lib/shipping/chosen-point.ts`).
   */
  const [servicePoint, setServicePoint] = useState<ServicePoint | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  /**
   * ONE key for the whole attempt.
   *
   * A ref, not state, and generated once: the entire purpose is that a
   * double-clicked button, a proxy timeout and a mobile browser replaying on
   * reconnect all send the SAME key so the API replays one order instead of
   * creating three. A key regenerated on re-render would defeat exactly the
   * behaviour idempotency exists to provide.
   */
  const idempotencyKey = useRef<string | null>(null);
  if (idempotencyKey.current === null) idempotencyKey.current = newIdempotencyKey();

  // Re-quote whenever the destination changes. Debounced because `postalCode` is
  // typed a character at a time and each keystroke would otherwise be a
  // rate-limited round trip.
  useEffect(() => {
    if (countryCode === "") {
      setQuote({ kind: "idle" });
      setShippingMethodId(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setQuote({ kind: "loading" });
      void fetchShippingQuote(
        {
          countryCode,
          // `null`, not `""`: the contract's postal code is
          // `.min(1).nullable()`, so an empty string is a validation failure
          // while an explicit null is "I have not told you yet".
          postalCode: postalCode.trim() === "" ? null : postalCode.trim(),
        },
        { signal: controller.signal },
      )
        .then((response) => {
          if (controller.signal.aborted) return;
          setQuote(
            response.destinationServed
              ? { kind: "options", options: response.options }
              : { kind: "unserved" },
          );
          // The previously chosen rate belonged to the previous destination and
          // is not valid here. Dropping it is what stops a Spanish rate being
          // submitted for a German address.
          setShippingMethodId(null);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setQuote({ kind: "failed" });
          setShippingMethodId(null);
        });
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [countryCode, postalCode, cart?.totals.grandTotal]);

  // A point belongs to ONE method and ONE destination: another method is
  // another carrier's network, and another postcode or city is somewhere the
  // chosen point may be nowhere near. Dropping it forces a fresh, deliberate
  // choice from the reloaded list.
  useEffect(() => {
    setServicePoint(null);
  }, [shippingMethodId, countryCode, postalCode, city]);

  if (cart === null || cart.items.length === 0) {
    return (
      <div className="mt-10 rounded-lg border border-line bg-surface p-10 text-center">
        <h2 className="text-lg font-medium text-ink">{t("emptyHeading")}</h2>
        <p className="mt-2 text-muted">{t("emptyBody")}</p>
        <Link
          href="/cart"
          className="mt-6 inline-block rounded border border-line px-6 py-3 text-sm font-medium text-ink hover:border-accent"
        >
          {t("backToCart")}
        </Link>
      </div>
    );
  }

  // `Minor` is a BRANDED integer, not a `number`: a plain number cannot reach
  // this function, which is what stops a major-unit float being formatted as if
  // it were minor units.
  const money = (amount: Minor): string => formatMoney(amount, cart.totals.currency, locale);

  // "1–2 días" / "2 días". Null when the rate states no transit time.
  const transitLabel = (min: number | null, max: number | null): string | null => {
    if (min !== null && max !== null && min !== max) return t("transitRange", { min, max });
    const days = min ?? max;
    return days === null ? null : t("transitSingle", { days });
  };

  // THE SUMMARY SHOWS WHAT WILL BE CHARGED. The cart knows no destination, so
  // its `shippingTotal` is always zero; the price of delivery is the SELECTED
  // quoted option's. The total is therefore the cart's grand total with its
  // (zero) cart-stage shipping swapped for that price — the same sum the API
  // recomputes and sends to the payment page. Until a method is picked the row
  // says so rather than showing a misleading "0,00 €".
  const selectedOption =
    quote.kind === "options"
      ? (quote.options.find((option) => option.rateId === shippingMethodId) ?? null)
      : null;
  const needsServicePoint = selectedOption?.deliveryType === "SERVICE_POINT";
  const awaitingServicePoint = needsServicePoint && servicePoint === null;
  const shippingLabel =
    selectedOption === null
      ? t("shippingPending")
      : selectedOption.isFree
        ? t("shippingFree")
        : money(selectedOption.priceGross);
  const displayedTotal =
    selectedOption === null
      ? cart.totals.grandTotal
      : add(
          subtract(cart.totals.grandTotal, cart.totals.shippingTotal),
          selectedOption.priceGross,
        );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cart === null) return;

    if (!acceptedTerms) {
      setErrorKey("terms");
      return;
    }
    if (shippingMethodId === null) {
      setErrorKey("shippingMethod");
      return;
    }
    if (awaitingServicePoint) {
      setErrorKey("servicePointRequired");
      return;
    }

    setSubmitting(true);
    setErrorKey(null);

    try {
      const session = await startCheckout(
        {
          cartId: cart.id,
          email,
          shippingAddress: {
            firstName,
            lastName,
            company: blankToNull(company),
            line1,
            // Required at checkout (Sendcloud spec §3.4, D5): carriers such as
            // InPost ES take the house number apart from the street, and
            // several need a phone for pickup notifications.
            houseNumber: houseNumber.trim(),
            line2: blankToNull(line2),
            city,
            region: blankToNull(region),
            postalCode,
            countryCode,
            phone: phone.trim(),
          },
          // Null means "same as shipping"; the API copies it. Sending a second
          // identical object would let the two drift apart in the order record.
          billingAddress: null,
          shippingMethodId,
          // Only for a pickup method; a HOME rate refuses any point.
          servicePointId: needsServicePoint && servicePoint !== null ? servicePoint.id : null,
          vatNumber: blankToNull(vatNumber),
          locale,
          acceptedTermsVersion: TERMS_VERSION,
          // Null without marketing consent: then the API reports nothing.
          adAttribution: collectAdAttribution(),
          // Where this visit came from (NX-20). No identifiers; the API
          // classifies it for the admin's sales-by-source report.
          traffic: collectTrafficSignals(),
        },
        // A conditional SPREAD, not `?? undefined`: under
        // `exactOptionalPropertyTypes` a key present with the value `undefined`
        // is not the same as an absent key, and the header would be built from
        // one either way.
        idempotencyKey.current === null ? {} : { idempotencyKey: idempotencyKey.current },
      );

      if (needsServicePoint && servicePoint !== null) {
        rememberChosenServicePoint(session.orderNumber, servicePoint);
      }

      // Measurement, after the order exists and before leaving for payment.
      // The "pay" click is add_shipping_info — the address and delivery method
      // were just submitted — and NEVER a purchase: the shopper may still
      // abandon the payment page. The confirmation page reports the purchase
      // with these lines and this total once the API says the order is PAID.
      const items = cartItems(cart);
      trackEvent({
        name: "add_shipping_info",
        items,
        value: displayedTotal,
        currency: cart.totals.currency,
        shippingTier: selectedOption === null ? "" : shippingMethodLabel(selectedOption, locale, ""),
      });
      rememberPendingPurchase({
        orderNumber: session.orderNumber,
        value: displayedTotal,
        shipping: selectedOption === null || selectedOption.isFree ? ZERO : selectedOption.priceGross,
        currency: cart.totals.currency,
        items,
      });

      // A full navigation, not a router push: the destination is the payment
      // provider's own domain and Next's client router cannot route to it.
      window.location.assign(session.checkoutUrl);
    } catch (error: unknown) {
      setSubmitting(false);
      const discountReason = isApiError(error)
        ? discountFailureReasonSchema.safeParse(error.reason)
        : null;
      if (
        discountReason !== null &&
        discountReason.success &&
        (discountReason.data === "EMAIL_OFFER_NOT_ELIGIBLE" ||
          discountReason.data === "USAGE_LIMIT_REACHED")
      ) {
        setErrorKey(
          discountReason.data === "EMAIL_OFFER_NOT_ELIGIBLE"
            ? "emailOfferNotEligible"
            : "offerUnavailable",
        );
        return;
      }
      const reason = isApiError(error) ? fulfilmentFailureReasonSchema.safeParse(error.reason) : null;
      if (reason !== null && reason.success) {
        // The point closed (or Sendcloud blinked) between choosing and paying:
        // drop it so the customer must choose again from the list.
        if (reason.data === "SERVICE_POINT_UNAVAILABLE") setServicePoint(null);
        setErrorKey(FULFILMENT_ERROR_KEY[reason.data]);
        return;
      }
      setErrorKey(
        isApiError(error) && error.code !== null ? CHECKOUT_ERROR_KEY[error.code] : "generic",
      );
    }
  }

  return (
    <>
      <div className="mt-8 rounded-xl border border-line bg-surface p-5">
        <CartDiscountForm />
      </div>
      <form onSubmit={handleSubmit} className="mt-10 grid gap-10 lg:grid-cols-[1fr_360px]">
      <div className="space-y-10">
        <section>
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("contactHeading")}
          </h2>
          <Field id="email" label={t("email")}>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
        </section>

        <section>
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("addressHeading")}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="firstName" label={t("firstName")}>
              <input
                id="firstName"
                required
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="lastName" label={t("lastName")}>
              <input
                id="lastName"
                required
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
          </div>
          <Field id="company" label={`${t("company")} (${t("optional")})`}>
            <input
              id="company"
              autoComplete="organization"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
          <Field id="line1" label={t("line1")}>
            <input
              id="line1"
              required
              autoComplete="address-line1"
              value={line1}
              onChange={(e) => setLine1(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
          <Field id="houseNumber" label={t("houseNumber")}>
            <input
              id="houseNumber"
              required
              maxLength={SHIPPING_HOUSE_NUMBER_MAX}
              value={houseNumber}
              onChange={(e) => setHouseNumber(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
          <Field id="line2" label={`${t("line2")} (${t("optional")})`}>
            <input
              id="line2"
              autoComplete="address-line2"
              value={line2}
              onChange={(e) => setLine2(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="city" label={t("city")}>
              <input
                id="city"
                required
                autoComplete="address-level2"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="region" label={`${t("region")} (${t("optional")})`}>
              <input
                id="region"
                autoComplete="address-level1"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="postalCode" label={t("postalCode")}>
              <input
                id="postalCode"
                required
                autoComplete="postal-code"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                className={INPUT_CLASS}
              />
            </Field>
            <Field id="countryCode" label={t("country")}>
              <select
                id="countryCode"
                required
                autoComplete="country"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">{t("countryPlaceholder")}</option>
                {countries.map((country) => (
                  <option key={country.code} value={country.code}>
                    {country.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field id="phone" label={t("phone")}>
            <input
              id="phone"
              required
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
          <Field id="vatNumber" label={`${t("vatNumber")} (${t("optional")})`}>
            <input
              id="vatNumber"
              value={vatNumber}
              onChange={(e) => setVatNumber(e.target.value)}
              className={INPUT_CLASS}
            />
          </Field>
        </section>

        <section>
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("shippingHeading")}
          </h2>
          <div className="mt-3" data-testid="shipping-options" data-state={quote.kind}>
            {quote.kind === "idle" && <p className="text-sm text-muted">{t("shippingPrompt")}</p>}
            {quote.kind === "loading" && (
              <p className="text-sm text-muted">{t("shippingLoading")}</p>
            )}
            {quote.kind === "unserved" && (
              <p className="text-sm text-red-600">{t("shippingUnserved")}</p>
            )}
            {quote.kind === "failed" && (
              <p className="text-sm text-red-600">{t("errors.generic")}</p>
            )}
            {quote.kind === "options" && quote.options.length === 0 && (
              <p className="text-sm text-red-600">{t("shippingNone")}</p>
            )}
            {quote.kind === "options" && quote.options.length > 0 && (
              <ul className="space-y-2">
                {quote.options.map((option) => (
                  <li key={option.rateId}>
                    <label className="flex cursor-pointer items-center gap-3 rounded border border-line p-3 text-sm text-ink hover:border-accent">
                      <input
                        type="radio"
                        name="shippingMethodId"
                        value={option.rateId}
                        checked={shippingMethodId === option.rateId}
                        onChange={() => setShippingMethodId(option.rateId)}
                      />
                      {/* RESOLVED, not rendered verbatim. `name` is a
                          locale-keyed record like every other user-facing name
                          the API sends; printing one member of it was how a
                          Spanish shopper came to choose "Standard (2-3 days)"
                          on the last page before payment. */}
                      <span className="min-w-0 flex-1">
                        <span className="block">
                          {shippingMethodLabel(option, locale, t("shippingUnnamed"))}
                        </span>
                        {methodSubline(option, transitLabel) !== "" && (
                          <span className="block text-xs text-muted2">
                            {methodSubline(option, transitLabel)}
                          </span>
                        )}
                      </span>
                      {/* `isFree` is carried by the API rather than inferred
                          from a zero price: "Free shipping" and a genuinely
                          zero-priced rate read very differently. */}
                      <span className="font-figure">
                        {option.isFree ? t("shippingFree") : money(option.priceGross)}
                      </span>
                    </label>
                    {option.deliveryType === "SERVICE_POINT" &&
                      shippingMethodId === option.rateId && (
                        <ServicePointPicker
                          rateId={option.rateId}
                          countryCode={countryCode}
                          postalCode={postalCode}
                          city={city}
                          selectedId={servicePoint?.id ?? null}
                          onSelect={(point) => {
                            setServicePoint(point);
                            setErrorKey(null);
                          }}
                        />
                      )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <aside className="h-fit rounded-lg border border-line bg-surface p-6">
        <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
          {t("summaryHeading")}
        </h2>
        <ul className="mt-4 space-y-2 text-sm">
          {cart.items.map((item) => (
            <li key={item.id}>
              <span className="flex justify-between gap-3">
                <span className="min-w-0 truncate text-muted">
                  {item.name} × {item.quantity}
                </span>
                <span className="font-figure text-ink">{money(item.lineTotalGross)}</span>
              </span>
              {/* The 2x1's free units, on the summary the customer pays from. */}
              {item.freeQuantity > 0 && (
                <span data-testid="summary-free-line" className="flex justify-between gap-3 text-accent">
                  <span className="min-w-0 truncate">
                    {item.name} × {item.freeQuantity}
                  </span>
                  <span className="text-xs font-semibold uppercase">{tPromo("free")}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-1 border-t border-line pt-4 text-sm">
          <Row label={t("subtotal")} value={money(cart.totals.subtotal)} />
          {(cart.discountCode !== null || cart.totals.discountTotal > 0) && (
            // The CODE beside the deduction, because "−5,00 €" alone does not
            // say WHICH coupon is carrying into a payment the customer is one
            // click from authorising. It is the shopper's own input echoed
            // back, not server prose, so rendering it verbatim is safe.
            //
            // Gated on the CODE, not on the amount, so this agrees with the
            // cart's coupon panel. Guarding on `discountTotal > 0` alone made an
            // accepted zero-deduction code (FREE_SHIPPING contributes ZERO to
            // the subtotal) visible in the cart and then vanish at checkout —
            // two surfaces disagreeing about the same cart.
            <Row
              label={
                cart.discountCode === null
                  ? t("discount")
                  : `${t("discount")} (${cart.discountCode})`
              }
              value={
                cart.totals.discountTotal > 0
                  ? `−${money(cart.totals.discountTotal)}`
                  : tDiscount("noSubtotalReduction")
              }
            />
          )}
          <Row label={t("shipping")} value={shippingLabel} testId="summary-shipping" />
        </dl>
        {cart.discountCodes.length > 1 && (
          <p className="mt-2 text-xs leading-relaxed text-muted2">
            {tDiscount("twoCodeHint")} {cart.discountCodes.join(" · ")}
          </p>
        )}
        <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
          <span className="text-sm text-muted">{t("total")}</span>
          <span data-testid="summary-total" className="font-figure text-2xl text-ink">
            {money(displayedTotal)}
          </span>
        </div>
        {/* Informational only. `taxTotal` is the VAT ALREADY INSIDE
            `grandTotal` — EU prices are shown VAT-inclusive — so it must never
            be added to anything on screen. */}
        <p className="mt-1 text-xs text-muted2">{t("taxNote")}</p>

        <label className="mt-6 flex items-start gap-3 text-sm text-muted">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            className="mt-1"
          />
          <span>
            {t("termsLabel")}{" "}
            <Link href="/terms" className="text-accent underline">
              {t("termsLink")}
            </Link>
          </span>
        </label>

        {errorKey !== null && (
          <p role="alert" className="mt-4 text-sm text-red-600">
            {t(`errors.${errorKey}`)}
          </p>
        )}

        {awaitingServicePoint && (
          <p id="service-point-hint" className="mt-4 text-sm text-muted">
            {t("servicePoint.submitHint")}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || awaitingServicePoint}
          aria-describedby={awaitingServicePoint ? "service-point-hint" : undefined}
          className="mt-6 w-full rounded bg-accent px-6 py-3 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? t("submitting") : t("submit")}
        </button>
        <Link
          href="/cart"
          className="mt-3 block text-center text-sm text-muted2 hover:text-ink"
        >
          {t("backToCart")}
        </Link>
      </aside>
      </form>
    </>
  );
}

const INPUT_CLASS =
  "w-full rounded border border-line bg-paper px-4 py-3 text-ink focus:border-accent focus:outline-none";

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-4">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

interface RowProps {
  readonly label: string;
  readonly value: string;
  readonly testId?: string;
}

function Row({ label, value, testId }: RowProps) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted">{label}</dt>
      <dd data-testid={testId} className="font-figure text-ink">
        {value}
      </dd>
    </div>
  );
}

/**
 * A shipping method's name in the active locale.
 *
 * `pickLocaleText` is the storefront's one resolver for a locale-keyed record
 * (active locale → Spanish → nothing) and is reused here rather than re-derived,
 * so a delivery method falls back exactly the way a category or a variant name
 * does. The extra step past it is deliberate: a category with no usable name
 * falls back to its SLUG and a variant to its SKU, but a shipping method has
 * neither — so any locale we do have beats a placeholder, and two methods never
 * collapse into the same label. `fallback` is reached only for a rate named in
 * no locale at all, which the API's selector already refuses to offer.
 */
function shippingMethodLabel(
  option: ShippingOptionDto,
  locale: Locale,
  fallback: string,
): string {
  return pickLocaleText(option.name, locale) ?? Object.values(option.name).at(0) ?? fallback;
}

/**
 * `""` → `null`.
 *
 * The address schema's optional members are `.nullable()`, not `.nullish()`, so
 * an empty text input submitted as `""` is a `min(1)` failure on `line1`-style
 * fields and a meaningless empty string everywhere else. `null` is the shape
 * that says "not provided".
 */
function blankToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * "InPost · 1–2 días" under a method's name — the carrier and the transit time,
 * each omitted when the rate does not state it. Empty when neither is known,
 * which is every rate not yet mapped to Sendcloud.
 */
function methodSubline(
  option: ShippingOptionDto,
  transitLabel: (min: number | null, max: number | null) => string | null,
): string {
  return [option.carrierName, transitLabel(option.transitDaysMin, option.transitDaysMax)]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
}
