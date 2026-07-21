import {
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type { Minor, OrderStatus } from "@nexum/contracts";

/**
 * Named domain errors.
 *
 * They extend Nest HTTP exceptions so the global AllExceptionsFilter renders the
 * typed error envelope with the right status automatically, while still being
 * NAMED types that unit tests can assert on precisely. Asserting
 * `rejects.toThrow(RefundExceedsRefundableError)` is a real check; asserting on
 * a message string passes for the wrong reason as soon as someone rewords it.
 */

export class OrderNotFoundError extends NotFoundException {
  constructor(reference: string) {
    super({ code: "ORDER_NOT_FOUND", message: `No order matches ${reference}` });
  }
}

// NOTE: the domain field is `orderStatus`, not `status`. `HttpException` already
// has a private `status`, and shadowing it is a compile error — one of the small
// reasons these errors are declared once, here, rather than inline at each site.

export class OrderNotPayableError extends ConflictException {
  constructor(
    readonly orderStatus: OrderStatus,
    readonly orderNumber: string,
  ) {
    super({
      code: "ORDER_NOT_PAYABLE",
      message: `Order ${orderNumber} is ${orderStatus} and cannot start a new checkout`,
    });
  }
}

export class OrderNotRefundableError extends ConflictException {
  constructor(
    readonly orderStatus: OrderStatus,
    readonly orderNumber: string,
  ) {
    super({
      code: "ORDER_NOT_REFUNDABLE",
      message: `Order ${orderNumber} is ${orderStatus}; only a paid order can be refunded`,
    });
  }
}

export class NoRefundablePaymentError extends ConflictException {
  constructor(readonly orderNumber: string) {
    super({
      code: "NO_REFUNDABLE_PAYMENT",
      message: `Order ${orderNumber} has no succeeded payment to refund against`,
    });
  }
}

/**
 * The refund ceiling. This is the check that makes a client-proposed amount
 * safe: whatever the caller asks for, the server independently computes
 * `grandTotal - refundedTotal` from the order row and refuses anything above it.
 */
export class RefundExceedsRefundableError extends UnprocessableEntityException {
  constructor(
    readonly requested: Minor,
    readonly refundable: Minor,
  ) {
    super({
      code: "REFUND_EXCEEDS_REFUNDABLE",
      message: `Requested refund of ${requested} exceeds the remaining refundable balance of ${refundable}`,
    });
  }
}

export class RefundAmountInvalidError extends UnprocessableEntityException {
  constructor(readonly requested: Minor) {
    super({
      code: "REFUND_AMOUNT_INVALID",
      message: `A refund must be greater than zero; got ${requested}`,
    });
  }
}

/**
 * An INTERNAL invariant breach, not a client error: the order's own line items
 * do not sum to its stored grand total. Refusing to open a Checkout session is
 * the only safe response — the alternative is charging a number that does not
 * match the order we will later invoice.
 */
export class CheckoutTotalMismatchError extends InternalServerErrorException {
  constructor(
    readonly computed: Minor,
    readonly stored: Minor,
    readonly orderNumber: string,
  ) {
    super({
      code: "CHECKOUT_TOTAL_MISMATCH",
      message: `Order ${orderNumber} line items sum to ${computed} but grandTotal is ${stored}`,
    });
  }
}

/**
 * The provider opened a checkout but handed back no correlation handle.
 *
 * `createSession` SCRAPES `checkoutToken` out of the 302 `Location` query string
 * inside a try/catch, so it is typed `string | null` and goes null silently
 * whenever the redirect is not a parseable absolute URL or simply omits the
 * parameter (contract §0 E1). Persisting an order in that state would mean
 * sending a customer to a payment page we can never match a webhook back to:
 * they would be charged, the settlement event would arrive, and it would
 * correlate to nothing. Failing the checkout is the only safe response.
 *
 * 500, not a 4xx — nothing the client sent caused this.
 */
export class CheckoutTokenMissingError extends InternalServerErrorException {
  constructor(readonly orderNumber: string) {
    super({
      code: "CHECKOUT_TOKEN_MISSING",
      message: `The payment provider returned no checkout token for order ${orderNumber}; refusing to redirect a customer to a payment page we cannot correlate`,
    });
  }
}

/**
 * A line's variant has not been mirrored to the provider yet.
 *
 * `CheckoutInitParams.items` carries a `variantId` and NOTHING else — no
 * amount, no price (contract §0 E3) — so the catalog mirror is the only channel
 * through which a price reaches the hosted payment page. An unmirrored variant
 * means we literally cannot express what to charge for that line.
 *
 * 503 and RETRYABLE: this is a sync outage, not a bad request. The mirror is
 * driven by the outbox, so the correct behaviour is to try again once it
 * catches up.
 */
export class VariantNotMirroredError extends ServiceUnavailableException {
  constructor(readonly sku: string) {
    super({
      code: "VARIANT_NOT_MIRRORED",
      message: `SKU ${sku} has not finished syncing to the payment provider; checkout cannot price this line yet`,
    });
  }
}

/**
 * The order carries a discount and the provider cannot express one.
 *
 * TagadaPay's checkout ships no coupon primitive and no per-item amount, so a
 * discounted order has exactly two possible outcomes: silently charge the
 * UNDISCOUNTED total (we overcharge a customer), or refuse. Refusing is the only
 * defensible one — and note the failure is loud at checkout rather than at
 * settlement, where the §6 amount check would have parked every discounted order
 * in PAYMENT_MISMATCH after the money moved.
 *
 * 422: the order is well-formed but cannot be fulfilled by this provider.
 * Promotions are out of scope for this integration.
 */
export class DiscountsUnsupportedError extends UnprocessableEntityException {
  constructor(readonly orderNumber: string) {
    super({
      code: "DISCOUNTS_UNSUPPORTED",
      message: `Order ${orderNumber} carries a discount, which the payment provider cannot represent; refusing rather than charging the undiscounted total`,
    });
  }
}

/** The webhook request did not carry verifiable raw bytes. */
export class WebhookSignatureError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "WebhookSignatureError";
  }
}

// ---------------------------------------------------------------------------
// TagadaPay gateway failures
//
// The SDK's error taxonomy splits cleanly in two, and the split is the only
// thing a caller actually needs to decide: is this worth retrying, or is it a
// request we should never send again? Everything transport-shaped
// (TagadaConnectionError, TagadaTimeoutError, TagadaRateLimitError) is the
// first; every other TagadaAPIError — auth, permission, not-found, validation —
// is the second. Two named errors, not eight, because eight would be eight
// `catch` arms that all do one of two things.
// ---------------------------------------------------------------------------

/**
 * The TagadaPay store could not be reached at boot.
 *
 * A plain `Error`, deliberately: this is thrown from `onModuleInit`, where
 * there is no request to render a status code onto. Its whole purpose is to
 * kill the process, so an HTTP shape would be theatre.
 */
export class TagadaBootCheckFailedError extends Error {
  constructor(
    readonly storeId: string,
    readonly reason: string,
  ) {
    super(
      `TagadaPay store ${storeId} was unreachable at boot: ${reason}. ` +
        `Refusing to start — a misconfigured key must fail here, not at the first customer's checkout.`,
    );
    this.name = "TagadaBootCheckFailedError";
  }
}

/**
 * TagadaPay was momentarily unreachable: connection, timeout or rate limit.
 *
 * RETRY IS SAFE and that is not an assumption — the gateway performs no local
 * writes, so a failure here happens before any state of ours has changed, and
 * every mutating call it makes carries an `idempotencyKey`.
 *
 * 503 rather than 500 because it is genuinely transient and the caller (or the
 * outbox) should try again.
 */
export class PaymentProviderUnavailableError extends ServiceUnavailableException {
  constructor(
    readonly operation: string,
    readonly reason: string,
  ) {
    super({
      code: "PAYMENT_PROVIDER_UNAVAILABLE",
      message: `The payment provider could not be reached while performing ${operation}: ${reason}`,
    });
  }
}

/**
 * TagadaPay rejected the request itself — a bad key, a missing permission, an
 * unknown id, a validation failure.
 *
 * Retrying an identical request produces an identical rejection, so this is
 * NOT a transient condition and must not be routed to a retry queue.
 *
 * The field is `providerStatusCode`, not `statusCode`: `HttpException` owns
 * enough of its own surface that shadowing near-misses are worth avoiding on
 * sight.
 */
export class PaymentProviderRequestError extends InternalServerErrorException {
  constructor(
    readonly operation: string,
    readonly providerStatusCode: number | null,
    readonly providerCode: string | null,
    readonly reason: string,
  ) {
    super({
      code: "PAYMENT_PROVIDER_REQUEST_FAILED",
      message: `The payment provider rejected ${operation}: ${reason}`,
    });
  }
}
