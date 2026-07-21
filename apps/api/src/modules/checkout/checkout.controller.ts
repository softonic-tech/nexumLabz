import { Body, Controller, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  createCheckoutSessionSchema,
  type CreateCheckoutSession,
} from "@nexum/contracts";

import { Public } from "../../common/decorators/public.decorator";
import { CurrentCartActor, type CartActor } from "../cart/cart-actor";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  CheckoutService,
  type CheckoutSessionResponse,
} from "./checkout.service";

/**
 * Checkout HTTP surface — the public "pay for my cart" route.
 *
 * `@Public()` for the same reason the cart routes are: a guest must be able to
 * buy without an account (spec §8). It is NOT unauthenticated in the sense that
 * matters — ownership of the cart is proven by the CART ACTOR (session or
 * anonymous token), never by a client-supplied id. The request names a `cartId`
 * only as a cross-check; CheckoutService acts solely on the cart the actor owns
 * and refuses a mismatch.
 *
 * Note what is absent: any amount, price, or total. The DTO cannot express one,
 * and the grand total is recomputed server-side inside `createFromCart`.
 */
@ApiTags("checkout")
@Controller("checkout")
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Reserve stock, create the order, and open a TagadaPay checkout session",
  })
  async start(
    @CurrentCartActor() actor: CartActor,
    @Body(new ZodValidationPipe(createCheckoutSessionSchema))
    body: CreateCheckoutSession,
  ): Promise<CheckoutSessionResponse> {
    return this.checkout.startCheckout(actor, body);
  }
}
