import { Module } from "@nestjs/common";

import { EmailModule } from "../email/email.module";
import { EmailOutboxHandler } from "../email/email-outbox.handler";
import { PaymentsModule } from "../payments/payments.module";
import { ProductSyncService } from "../payments/product-sync.service";
import { createCatalogSyncHandlers } from "../payments/catalog-sync.outbox-handler";
import { RevalidationModule } from "../revalidation/revalidation.module";
import { RevalidationOutboxHandler } from "../revalidation/revalidation.outbox-handler";
import { AdminJobsController } from "./admin-jobs.controller";
import { AdminJobsService } from "./admin-jobs.service";
import { OutboxDispatcher } from "./outbox.dispatcher";
import {
  OUTBOX_REPOSITORY,
  PrismaOutboxRepository,
} from "./outbox.repository";
import {
  DEFAULT_OUTBOX_POLL_INTERVAL_MS,
  OUTBOX_POLL_INTERVAL_MS,
  OutboxRunner,
} from "./outbox.runner";
import {
  DEFAULT_OUTBOX_POLICY,
  OUTBOX_HANDLERS,
  OUTBOX_POLICY,
  type OutboxHandler,
} from "./outbox.types";

/**
 * OutboxModule — the transactional outbox READ side.
 *
 * Provides the Prisma-backed repository (the `FOR UPDATE SKIP LOCKED` claim),
 * the retry policy, the `OutboxDispatcher` that routes claimed rows to the
 * handler registered for each topic, and the `OutboxRunner` poll loop.
 *
 * HANDLER REGISTRATION. `OUTBOX_HANDLERS` is the list the runner registers on
 * start. It binds the `email` consumer and the catalog-mirror consumers (one
 * per `catalog.product.*` / `catalog.variant.*` topic — see
 * `createCatalogSyncHandlers`), so a catalog write actually reaches TagadaPay
 * instead of dead-lettering. That mirror is load-bearing rather than a nicety:
 * TagadaPay checkout accepts a `variantId` and no amount, so an unmirrored
 * variant is one that cannot be sold. As the invoice-pdf, order-fulfilment and
 * notifications consumers are built they are appended here the same way (and
 * until then, rows for those topics fail routing and surface in the DLQ at
 * /admin/jobs rather than being silently marked done).
 *
 * The runner does NOT start on module init — see OutboxRunner for why — so
 * importing this module (as both AppModule and the integration tests do) is
 * side-effect free. `apps/api/src/main.ts` calls `OutboxRunner.start()` after
 * the server is listening.
 */
@Module({
  imports: [EmailModule, PaymentsModule, RevalidationModule],
  providers: [
    PrismaOutboxRepository,
    { provide: OUTBOX_REPOSITORY, useExisting: PrismaOutboxRepository },
    { provide: OUTBOX_POLICY, useValue: DEFAULT_OUTBOX_POLICY },
    { provide: OUTBOX_POLL_INTERVAL_MS, useValue: DEFAULT_OUTBOX_POLL_INTERVAL_MS },
    {
      provide: OUTBOX_HANDLERS,
      inject: [EmailOutboxHandler, ProductSyncService, RevalidationOutboxHandler],
      useFactory: (
        email: EmailOutboxHandler,
        productSync: ProductSyncService,
        revalidation: RevalidationOutboxHandler,
      ): readonly OutboxHandler[] => [
        email,
        ...createCatalogSyncHandlers(productSync),
        // Its own topic, not a second handler on the catalog topics: the
        // dispatcher refuses two handlers per topic, and separate rows give the
        // storefront purge its own retry budget so a storefront mid-deploy
        // cannot delay the TagadaPay mirror.
        revalidation,
      ],
    },
    OutboxDispatcher,
    OutboxRunner,
    AdminJobsService,
  ],
  controllers: [AdminJobsController],
  exports: [OutboxDispatcher, OutboxRunner, OUTBOX_REPOSITORY, OUTBOX_POLICY],
})
export class OutboxModule {}
