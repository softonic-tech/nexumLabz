import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import { ThrottlerModule } from "../throttler/throttler.module";
import { CategoriesController } from "./categories.controller";
import {
  CATEGORIES_REPOSITORY,
  PrismaCategoriesRepository,
} from "./categories.repository";
import { CategoriesService } from "./categories.service";

/**
 * CategoriesModule — collections, their per-locale names and their ordering.
 *
 * OWNS exactly one thing: READING the category list for navigation. That is a
 * narrow charter and it is deliberate, because this directory was an empty
 * `@Module({})` sitting next to a CatalogModule that already owned every
 * category WRITE (`PUT /v1/admin/products/:id/categories`) and every category
 * READ that happens through a product. Two plausible homes for one concern is
 * how a codebase grows a second, subtly different definition of "visible".
 *
 * The split that keeps that from happening:
 *  * CatalogModule owns a category AS SEEN FROM A PRODUCT — writes, assignment,
 *    and the nested shape on a product payload.
 *  * This module owns the category list AS NAVIGATION — the standalone entity,
 *    its own ordering, and the shopper-visible product count.
 *
 * Nothing here writes. If a category CRUD surface is ever needed it belongs on
 * the admin controller alongside the assignment route it must stay consistent
 * with, not here.
 */
@Module({
  imports: [PrismaModule, ThrottlerModule],
  controllers: [CategoriesController],
  providers: [
    CategoriesService,
    { provide: CATEGORIES_REPOSITORY, useClass: PrismaCategoriesRepository },
  ],
  exports: [CategoriesService],
})
export class CategoriesModule {}
