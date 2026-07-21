import {
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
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

export class CheckoutSessionUrlMissingError extends InternalServerErrorException {
  constructor(readonly sessionId: string) {
    super({
      code: "CHECKOUT_URL_MISSING",
      message: `Stripe Checkout session ${sessionId} returned no redirect URL`,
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
