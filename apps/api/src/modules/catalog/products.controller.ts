import { Controller, Get, Param, Query } from "@nestjs/common";
import { slugSchema, type Paginated, type Product } from "@nexum/contracts";
import { Public } from "../../common/decorators/public.decorator";
import { ProductsService } from "./products.service";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import {
  publicProductListQuerySchema,
  type PublicProductListQuery,
} from "./dto/catalog.dto";

/**
 * The public catalog. Read-only, unauthenticated.
 *
 * There is no write verb on this controller at all. Admin writes live on a
 * SEPARATE controller behind a role guard rather than as guarded methods mixed
 * in here — so "is this endpoint public?" is answered by which file it is in,
 * not by scanning each method for a decorator that might be missing.
 */
@Controller("products")
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  /**
   * The query is parsed by a `.strict()` schema with NO `status` and NO
   * `includeDeleted` member. A caller appending `?status=DRAFT` gets a 400, not
   * a draft product: the privileged filters are unreachable because they are
   * absent from the schema, not because a runtime check remembers to reject them.
   */
  @Public()
  @Get()
  async list(
    @Query(new ZodValidationPipe(publicProductListQuerySchema))
    query: PublicProductListQuery,
  ): Promise<Paginated<Product>> {
    return this.products.listPublic(query, query.locale);
  }

  /**
   * Resolves current slugs and historic ones alike, so a renamed product does
   * not 404 every inbound link that predates the rename.
   */
  @Public()
  @Get(":slug")
  async detail(
    @Param("slug", new ZodValidationPipe(slugSchema)) slug: string,
  ): Promise<Product> {
    return this.products.getBySlugPublic(slug);
  }
}
