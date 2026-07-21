import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import { ORDER_STATE_PORT, TransitionTableOrderState } from "./order-state.port";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { ProductSyncService } from "./product-sync.service";
import { PAYMENTS_REPOSITORY } from "./repository/payments.repository";
import { PrismaPaymentsRepository } from "./repository/prisma-payments.repository";
import { STRIPE_GATEWAY } from "./stripe/stripe.gateway";
import { LiveStripeGateway } from "./stripe/live-stripe.gateway";
import { StripeWebhookController } from "./stripe-webhook.controller";
import { StripeWebhookService } from "./stripe-webhook.service";

/**
 * PaymentsModule — the ONLY module that talks to Stripe.
 *
 * Everything Stripe-shaped is behind `STRIPE_GATEWAY`, so "what can this system
 * do to Stripe" has exactly one answer, in one file, and a test can substitute
 * the whole integration without a cast.
 *
 * Three seams are bound to token-based ports so the modules that will own them
 * can take over without editing anything here (see followUps):
 *   - PAYMENTS_REPOSITORY — persistence, currently Prisma-backed.
 *   - STRIPE_GATEWAY      — the live SDK adapter.
 *   - ORDER_STATE_PORT    — order transitions, until OrdersModule ships its
 *                           domain service; rebinding this token is the whole
 *                           migration.
 *
 * Services are EXPORTED because the checkout, orders, admin and catalog modules
 * call them in-process rather than over HTTP: CheckoutModule opens a Checkout
 * session once it has verified cart ownership, and CatalogModule calls
 * `ProductSyncService.enqueueSync` inside its own write transaction.
 */
@Module({
  imports: [PrismaModule],
  controllers: [PaymentsController, StripeWebhookController],
  providers: [
    PaymentsService,
    StripeWebhookService,
    ProductSyncService,
    { provide: PAYMENTS_REPOSITORY, useClass: PrismaPaymentsRepository },
    { provide: STRIPE_GATEWAY, useClass: LiveStripeGateway },
    { provide: ORDER_STATE_PORT, useClass: TransitionTableOrderState },
  ],
  exports: [PaymentsService, ProductSyncService, StripeWebhookService, STRIPE_GATEWAY],
})
export class PaymentsModule {}
