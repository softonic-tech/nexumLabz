import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { ThrottlerModule } from "../throttler/throttler.module";
import { ProductsService } from "./products.service";
import { ProductInventoryService } from "./product-inventory.service";
import { ProductsController } from "./products.controller";
import { AdminProductsController } from "./admin-products.controller";
import { CATALOG_BASE_COUNTRY, TaxRateResolver } from "./tax-rate.resolver";

/**
 * CatalogModule — products, variants, media, categories, inventory.
 *
 * OWNS: the sellable catalog. The VARIANT is the sellable unit; a
 * single-variant product still gets exactly one variant row.
 *
 * DOES NOT OWN, AND DELIBERATELY DOES NOT TOUCH:
 *  - The payment gateway. Every mutation writes an outbox row in the same
 *    transaction and the catalog-sync worker acts on it (spec §9). There is no
 *    `@tagadapay/node-sdk` import in this directory, which is the check worth
 *    running on any future change here.
 *  - Tax RATES. `TaxRateResolver` reads the `tax_rate` table directly as an
 *    interim measure; TaxModule should provide it. See followUps.
 *  - Auth. The controllers carry `@Roles` from AuthModule and rely on the
 *    globally registered JwtAuthGuard + RolesGuard (spec §8). The local
 *    stand-ins that existed while AuthModule was a placeholder are deleted.
 *
 * `ProductsService` and `ProductInventoryService` are EXPORTED because cart,
 * checkout and orders all need to read variants and hold stock. They will
 * import this module rather than reach into Prisma for catalog tables — which
 * is what keeps price derivation and the oversell guard in one place instead of
 * reimplemented per caller.
 */
@Module({
  // ThrottlerModule imported EXPLICITLY, not relied upon as global: the
  // public catalog routes carry @UseGuards(ThrottleGuard), and a guard whose
  // provider is only present when some other module happened to pull it in
  // is a rate limit that silently disappears under a different composition.
  imports: [PrismaModule, ThrottlerModule],
  controllers: [ProductsController, AdminProductsController],
  providers: [
    ProductsService,
    ProductInventoryService,
    TaxRateResolver,
    {
      // Interim home for the store's base country; belongs in validated config
      // as STORE_BASE_COUNTRY. "ES" matches the storefront's default locale.
      provide: CATALOG_BASE_COUNTRY,
      useValue: "ES",
    },
  ],
  exports: [ProductsService, ProductInventoryService],
})
export class CatalogModule {}
