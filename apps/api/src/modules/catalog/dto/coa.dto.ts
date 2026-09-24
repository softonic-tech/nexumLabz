import { z } from "zod";
import { idSchema } from "@nexum/contracts";

/**
 * `GET /v1/products/:slug/coa?variantId=` — which variant's certificate.
 *
 * REQUIRED, not defaulted to "the first variant with a batch": a certificate
 * belongs to a lot, and a lot to one variant, so a link that did not name the
 * variant would show the wrong PDF for every other size of the product — the
 * exact bug this route replaced. `.strict()` so an unknown parameter is a 400.
 *
 * Declared in its own file rather than `catalog.dto.ts`: this is a query
 * shape with one consumer (the storefront builds the URL by hand, since the
 * response is a redirect, not JSON), and it keeps unrelated catalog DTO
 * changes from colliding with it.
 */
export const productCoaQuerySchema = z
  .object({
    variantId: idSchema,
  })
  .strict();

export type ProductCoaQuery = z.infer<typeof productCoaQuerySchema>;
