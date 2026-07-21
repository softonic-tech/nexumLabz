import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import {
  SHIPPING_TAX_RESOLVER,
  PrismaShippingTaxResolver,
} from "./shipping-tax.resolver";
import {
  SHIPPING_REPOSITORY,
  PrismaShippingRepository,
} from "./shipping.repository";
import { ShippingService } from "./shipping.service";

/**
 * ShippingModule — the server-side source of the shipping charge.
 *
 * OWNS: zones, weight/price/flat rate strategies, free-over-threshold, and the
 * country restriction (a destination with no zone is refused, structurally).
 *
 * Two symbol-token seams, both Prisma in production and in-memory doubles in the
 * unit tests, so the selection and tax logic is provable without a database:
 *
 *  * SHIPPING_REPOSITORY   — resolves the active zone + rates for a destination.
 *  * SHIPPING_TAX_RESOLVER — the VAT rate to split the gross rate into net + tax.
 *
 * ShippingService is exported because CheckoutModule must resolve the charge
 * from the chosen `shippingMethodId` before handing it to `OrdersService`
 * (spec §13) — the API never accepts a shipping amount from the client.
 */
@Module({
  imports: [PrismaModule],
  providers: [
    ShippingService,
    { provide: SHIPPING_REPOSITORY, useClass: PrismaShippingRepository },
    { provide: SHIPPING_TAX_RESOLVER, useClass: PrismaShippingTaxResolver },
  ],
  exports: [ShippingService],
})
export class ShippingModule {}
