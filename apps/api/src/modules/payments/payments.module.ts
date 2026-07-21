import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import { ORDER_STATE_PORT, TransitionTableOrderState } from "./order-state.port";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { ProductSyncService } from "./product-sync.service";
import { PAYMENTS_REPOSITORY } from "./repository/payments.repository";
import { PrismaPaymentsRepository } from "./repository/prisma-payments.repository";
import { LiveTagadaGateway } from "./tagada/live-tagada.gateway";
import { TAGADA_GATEWAY } from "./tagada/tagada.gateway";
import { TagadaWebhookController } from "./webhook/tagada-webhook.controller";
import { TagadaWebhookService } from "./webhook/tagada-webhook.service";

/**
 * PaymentsModule — the ONLY module that talks to TagadaPay.
 *
 * Everything provider-shaped sits behind `TAGADA_GATEWAY`, so "what can this
 * system do to the payment provider" has exactly one answer, in one file, and a
 * test can substitute the whole integration without a cast.
 *
 * THREE SEAMS ARE TOKEN-BOUND so the modules that will eventually own them can
 * take over without editing anything here:
 *   - PAYMENTS_REPOSITORY — persistence, currently Prisma-backed.
 *   - TAGADA_GATEWAY      — the live TagadaPay adapter.
 *   - ORDER_STATE_PORT    — order transitions, until OrdersModule ships its
 *                           domain service; rebinding this token is the whole
 *                           migration.
 *
 * THERE IS EXACTLY ONE GATEWAY AND EXACTLY ONE WEBHOOK PLANE. The transitional
 * state where a Stripe adapter and a Tagada adapter were both bound is over —
 * `stripe/**`, `STRIPE_GATEWAY` and the Stripe webhook pair are deleted. Two
 * live payment adapters in one container is a routing decision nobody made, and
 * the way it fails is that a refund goes to the provider that did not take the
 * money.
 *
 * SIMILARLY, THERE IS EXACTLY ONE REFUND IMPLEMENTATION. `refundOrder` lives on
 * `PaymentsService` and nowhere else. A parallel pass grew a second one in a
 * separate `RefundsModule`; both wrote the same ledger against the same order,
 * which is a double refund waiting for two operators to click at once. The
 * integration contract (§2, §11 Lane C) puts it here, so here is where it stayed.
 *
 * Services are EXPORTED because the checkout, orders, admin and catalog modules
 * call them in-process rather than over HTTP: CheckoutModule opens a checkout
 * session once it has verified cart ownership, and CatalogModule calls
 * `ProductSyncService.enqueueSync` inside its own write transaction.
 */
@Module({
  imports: [PrismaModule],
  controllers: [PaymentsController, TagadaWebhookController],
  providers: [
    PaymentsService,
    TagadaWebhookService,
    ProductSyncService,
    { provide: PAYMENTS_REPOSITORY, useClass: PrismaPaymentsRepository },
    { provide: TAGADA_GATEWAY, useClass: LiveTagadaGateway },
    { provide: ORDER_STATE_PORT, useClass: TransitionTableOrderState },
  ],
  exports: [
    PaymentsService,
    ProductSyncService,
    TagadaWebhookService,
    TAGADA_GATEWAY,
  ],
})
export class PaymentsModule {}
