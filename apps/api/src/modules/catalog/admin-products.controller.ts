import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import {
  createProductSchema,
  idSchema,
  updateProductSchema,
  type CreateProduct,
  type CreateVariant,
  type InventoryItem,
  type Paginated,
  type Product,
  type ProductVariant,
  type UpdateProduct,
} from "@nexum/contracts";
import { ProductsService } from "./products.service";
import { ProductInventoryService } from "./product-inventory.service";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";

import { Roles } from "../auth/guards/roles.guard";
import { CurrentUser, type Principal } from "../auth/security/principal";

import {
  addMediaSchema,
  addVariantSchema,
  adjustInventorySchema,
  adminProductListQuerySchema,
  setCategoriesSchema,
  setInventoryPolicySchema,
  setRestrictionsSchema,
  updateVariantSchema,
  type AddMedia,
  type AdjustInventory,
  type AdminProductListQuery,
  type SetCategories,
  type SetInventoryPolicy,
  type SetRestrictions,
  type UpdateVariant,
} from "./dto/catalog.dto";

/**
 * Every catalog write in the system.
 *
 * THE GUARD AND THE ROLES ARE DECLARED AT CLASS LEVEL, ONCE. Per-method
 * annotation is the common pattern and it is the wrong one here: adding a new
 * endpoint to this controller and forgetting the decorator would ship an
 * unauthenticated write path, and nothing about the resulting code looks wrong.
 * Declared on the class, a new method inherits the restriction by default and
 * the failure mode of forgetting something is a 403 in development.
 *
 * `admin-products.controller.test.ts` reflects over every handler and asserts
 * CUSTOMER can reach none of them — including handlers added after this comment
 * was written, which is the point.
 *
 * CUSTOMER is deliberately absent from the role list. STAFF and ADMIN differ
 * elsewhere (spec §8 requires a fresh 2FA assertion for admin surfaces); this
 * module does not encode that distinction and defers it to the auth layer.
 */
@Controller("admin/products")

@Roles("STAFF", "ADMIN")
export class AdminProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly inventory: ProductInventoryService,
  ) {}

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  @Get()
  async list(
    @Query(new ZodValidationPipe(adminProductListQuerySchema))
    query: AdminProductListQuery,
  ): Promise<Paginated<Product>> {
    return this.products.listAdmin(query, query.locale);
  }

  @Get(":id")
  async detail(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
  ): Promise<Product> {
    return this.products.getByIdAdmin(id);
  }

  // -------------------------------------------------------------------------
  // Product lifecycle
  // -------------------------------------------------------------------------

  @Post()
  async create(
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProduct,
    @CurrentUser() user: Principal,
  ): Promise<Product> {
    return this.products.create(body, user.customerId);
  }

  @Patch(":id")
  async update(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProduct,
    @CurrentUser() user: Principal,
  ): Promise<Product> {
    return this.products.update(id, body, user.customerId);
  }

  @Post(":id/publish")
  async publish(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @CurrentUser() user: Principal,
  ): Promise<Product> {
    return this.products.setPublished(id, true, user.customerId);
  }

  @Post(":id/unpublish")
  async unpublish(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @CurrentUser() user: Principal,
  ): Promise<Product> {
    return this.products.setPublished(id, false, user.customerId);
  }

  /**
   * Soft delete. 204 with no body: the resource is intentionally still there
   * (archived), so returning it would invite a client to keep rendering it.
   */
  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @CurrentUser() user: Principal,
  ): Promise<void> {
    await this.products.softDelete(id, user.customerId);
  }

  @Post(":id/restore")
  async restore(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @CurrentUser() user: Principal,
  ): Promise<Product> {
    return this.products.restore(id, user.customerId);
  }

  // -------------------------------------------------------------------------
  // Variants
  // -------------------------------------------------------------------------

  @Post(":id/variants")
  async addVariant(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(addVariantSchema)) body: CreateVariant,
    @CurrentUser() user: Principal,
  ): Promise<ProductVariant> {
    return this.products.addVariant(id, body, user.customerId);
  }

  @Patch("variants/:variantId")
  async updateVariant(
    @Param("variantId", new ZodValidationPipe(idSchema)) variantId: string,
    @Body(new ZodValidationPipe(updateVariantSchema)) body: UpdateVariant,
    @CurrentUser() user: Principal,
  ): Promise<ProductVariant> {
    return this.products.updateVariant(variantId, body, user.customerId);
  }

  @Delete("variants/:variantId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteVariant(
    @Param("variantId", new ZodValidationPipe(idSchema)) variantId: string,
    @CurrentUser() user: Principal,
  ): Promise<void> {
    await this.products.deleteVariant(variantId, user.customerId);
  }

  // -------------------------------------------------------------------------
  // Inventory
  // -------------------------------------------------------------------------

  @Get("variants/:variantId/inventory")
  async getInventory(
    @Param("variantId", new ZodValidationPipe(idSchema)) variantId: string,
  ): Promise<InventoryItem> {
    return this.inventory.get(variantId);
  }

  @Post("variants/:variantId/inventory/adjust")
  async adjustInventory(
    @Param("variantId", new ZodValidationPipe(idSchema)) variantId: string,
    @Body(new ZodValidationPipe(adjustInventorySchema))
    body: AdjustInventory,
    @CurrentUser() user: Principal,
  ): Promise<InventoryItem> {
    return this.inventory.adjust(variantId, body, user.customerId);
  }

  @Put("variants/:variantId/inventory/policy")
  async setInventoryPolicy(
    @Param("variantId", new ZodValidationPipe(idSchema)) variantId: string,
    @Body(new ZodValidationPipe(setInventoryPolicySchema))
    body: SetInventoryPolicy,
  ): Promise<InventoryItem> {
    return this.inventory.setPolicy(variantId, body);
  }

  // -------------------------------------------------------------------------
  // Media, categories, restrictions
  // -------------------------------------------------------------------------

  @Post(":id/media")
  async addMedia(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(addMediaSchema)) body: AddMedia,
    @CurrentUser() user: Principal,
  ): Promise<Product> {
    return this.products.addMedia(id, body, user.customerId);
  }

  @Delete(":id/media/:mediaId")
  async removeMedia(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Param("mediaId", new ZodValidationPipe(idSchema)) mediaId: string,
  ): Promise<Product> {
    return this.products.removeMedia(id, mediaId);
  }

  @Put(":id/categories")
  async setCategories(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(setCategoriesSchema)) body: SetCategories,
  ): Promise<Product> {
    return this.products.setCategories(id, body);
  }

  @Put(":id/restrictions")
  async setRestrictions(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(setRestrictionsSchema))
    body: SetRestrictions,
  ): Promise<Product> {
    return this.products.setRestrictions(id, body);
  }
}
