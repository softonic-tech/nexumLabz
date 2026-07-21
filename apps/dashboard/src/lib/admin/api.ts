import { z } from "zod";
import {
  adminCustomerSchema,
  orderSchema,
  productSchema,
  refundSchema,
  type CreateProduct,
  type UpdateProduct,
} from "@nexum/contracts";
import { parseOrThrow, type AdminHttp } from "./http";
import {
  paginatedCustomersSchema,
  paginatedOrdersSchema,
  paginatedProductsSchema,
  lowStockVariantSchema,
  metricsOverviewSchema,
  recentOrderSchema,
  topProductSchema,
  type AdjustInventoryRequest,
  type CreateRefundRequest,
  type TransitionOrderRequest,
  type UpdateVariantRequest,
} from "./schemas";
import { productSyncStatusMapSchema, type ProductSyncStatus } from "./provider-sync";

/**
 * The typed admin API surface.
 *
 * Every function here takes an `AdminHttp` rather than reaching for a module
 * singleton. That is what makes the whole layer testable with a hand-written
 * fake and no `vi.stubGlobal('fetch', …)`, and it is what lets the auth-shell
 * slice's real client drop in without touching a single call site.
 *
 * Every RESPONSE goes through `parseOrThrow`. There is no `as` in this file.
 */

export interface AdminProductListParams {
  readonly status?: "DRAFT" | "ACTIVE" | "ARCHIVED";
  readonly search?: string;
  readonly category?: string;
  readonly sort?: "newest" | "price_asc" | "price_desc" | "name";
  readonly includeDeleted?: boolean;
  readonly locale?: "es" | "en";
  readonly cursor?: string;
  readonly limit?: number;
}

export async function listProducts(
  http: AdminHttp,
  params: AdminProductListParams,
): Promise<z.infer<typeof paginatedProductsSchema>> {
  const response = await http.request({
    method: "GET",
    path: "/admin/products",
    query: {
      status: params.status,
      search: params.search,
      category: params.category,
      sort: params.sort,
      includeDeleted: params.includeDeleted,
      locale: params.locale,
      cursor: params.cursor,
      limit: params.limit,
    },
  });

  return parseOrThrow(paginatedProductsSchema, response);
}

export async function getProduct(
  http: AdminHttp,
  id: string,
): Promise<z.infer<typeof productSchema>> {
  const response = await http.request({ method: "GET", path: `/admin/products/${id}` });
  return parseOrThrow(productSchema, response);
}

export async function createProduct(
  http: AdminHttp,
  body: CreateProduct,
): Promise<z.infer<typeof productSchema>> {
  const response = await http.request({
    method: "POST",
    path: "/admin/products",
    body,
  });
  return parseOrThrow(productSchema, response);
}

export async function updateProduct(
  http: AdminHttp,
  id: string,
  body: UpdateProduct,
): Promise<z.infer<typeof productSchema>> {
  const response = await http.request({
    method: "PATCH",
    path: `/admin/products/${id}`,
    body,
  });
  return parseOrThrow(productSchema, response);
}

export async function publishProduct(
  http: AdminHttp,
  id: string,
): Promise<z.infer<typeof productSchema>> {
  const response = await http.request({
    method: "POST",
    path: `/admin/products/${id}/publish`,
  });
  return parseOrThrow(productSchema, response);
}

export async function unpublishProduct(
  http: AdminHttp,
  id: string,
): Promise<z.infer<typeof productSchema>> {
  const response = await http.request({
    method: "POST",
    path: `/admin/products/${id}/unpublish`,
  });
  return parseOrThrow(productSchema, response);
}

/**
 * Soft delete. Returns 204 with no body, so there is nothing to parse — but the
 * status is still checked, because a silently-swallowed 403 would render as a
 * successful delete and the operator would only find out on the next page load.
 */
export async function deleteProduct(http: AdminHttp, id: string): Promise<void> {
  const response = await http.request({
    method: "DELETE",
    path: `/admin/products/${id}`,
  });
  parseOrThrow(z.unknown(), response);
}

export async function restoreProduct(
  http: AdminHttp,
  id: string,
): Promise<z.infer<typeof productSchema>> {
  const response = await http.request({
    method: "POST",
    path: `/admin/products/${id}/restore`,
  });
  return parseOrThrow(productSchema, response);
}

export async function updateVariant(
  http: AdminHttp,
  variantId: string,
  body: UpdateVariantRequest,
): Promise<z.infer<typeof productSchema>> {
  const response = await http.request({
    method: "PATCH",
    path: `/admin/products/variants/${variantId}`,
    body,
  });
  return parseOrThrow(productSchema, response);
}

export async function adjustInventory(
  http: AdminHttp,
  variantId: string,
  body: AdjustInventoryRequest,
): Promise<void> {
  const response = await http.request({
    method: "POST",
    path: `/admin/products/variants/${variantId}/inventory/adjust`,
    body,
  });
  parseOrThrow(z.unknown(), response);
}

/**
 * Per-product catalog sync status.
 *
 * Returns null rather than throwing when the endpoint is absent (404): the
 * indicator is supplementary, and a missing sync projection must not take the
 * whole product list down with it. The null propagates to `resolveSyncStatus`,
 * which renders UNKNOWN — an honest "we could not determine this" rather than a
 * green badge that has not checked anything. See provider-sync.ts.
 */
export async function listProductSyncStatus(
  http: AdminHttp,
  productIds: readonly string[],
): Promise<readonly ProductSyncStatus[] | null> {
  if (productIds.length === 0) {
    return [];
  }

  const response = await http.request({
    method: "GET",
    path: "/admin/products/sync-status",
    query: { productIds: productIds.join(",") },
  });

  if (response.status === 404 || response.status === 501) {
    return null;
  }

  return parseOrThrow(productSyncStatusMapSchema, response);
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export interface AdminOrderListParams {
  readonly status?: string;
  readonly email?: string;
  readonly orderNumber?: string;
  readonly cursor?: string;
  readonly limit?: number;
}

export async function listOrders(
  http: AdminHttp,
  params: AdminOrderListParams,
): Promise<z.infer<typeof paginatedOrdersSchema>> {
  const response = await http.request({
    method: "GET",
    path: "/admin/orders",
    query: {
      status: params.status,
      email: params.email,
      orderNumber: params.orderNumber,
      cursor: params.cursor,
      limit: params.limit,
    },
  });

  return parseOrThrow(paginatedOrdersSchema, response);
}

export async function getOrder(
  http: AdminHttp,
  orderNumber: string,
): Promise<z.infer<typeof orderSchema>> {
  const response = await http.request({
    method: "GET",
    path: `/admin/orders/${orderNumber}`,
  });
  return parseOrThrow(orderSchema, response);
}

export async function transitionOrder(
  http: AdminHttp,
  orderNumber: string,
  body: TransitionOrderRequest,
): Promise<z.infer<typeof orderSchema>> {
  const response = await http.request({
    method: "PATCH",
    path: `/admin/orders/${orderNumber}/status`,
    body,
  });
  return parseOrThrow(orderSchema, response);
}

/**
 * Record a refund INTENT.
 *
 * Carries an `Idempotency-Key` because this is a money-creating POST (spec §9):
 * a double-submitted refund form must replay the first response, not issue a
 * second refund. The key is supplied by the caller so a retry of the SAME user
 * action reuses it — generating one inside this function would make every retry
 * a fresh, non-idempotent request, which is worse than not having a key at all.
 */
export async function requestRefund(
  http: AdminHttp,
  orderNumber: string,
  body: CreateRefundRequest,
  idempotencyKey: string,
): Promise<z.infer<typeof refundSchema>> {
  const response = await http.request({
    method: "POST",
    path: `/admin/orders/${orderNumber}/refunds`,
    body,
    idempotencyKey,
  });
  return parseOrThrow(refundSchema, response);
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export interface AdminCustomerListParams {
  readonly email?: string;
  readonly role?: "CUSTOMER" | "STAFF" | "ADMIN";
  readonly anonymised?: "true" | "false";
  readonly cursor?: string;
  readonly limit?: number;
}

export async function listCustomers(
  http: AdminHttp,
  params: AdminCustomerListParams,
): Promise<z.infer<typeof paginatedCustomersSchema>> {
  const response = await http.request({
    method: "GET",
    path: "/admin/users",
    query: {
      email: params.email,
      role: params.role,
      anonymised: params.anonymised,
      cursor: params.cursor,
      limit: params.limit,
    },
  });

  return parseOrThrow(paginatedCustomersSchema, response);
}

export async function getCustomer(
  http: AdminHttp,
  customerId: string,
): Promise<z.infer<typeof adminCustomerSchema>> {
  const response = await http.request({
    method: "GET",
    path: `/admin/users/${customerId}`,
  });
  return parseOrThrow(adminCustomerSchema, response);
}

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

export interface MetricsWindowParams {
  readonly from?: string;
  readonly to?: string;
  readonly currency?: string;
}

export async function getMetricsOverview(
  http: AdminHttp,
  params: MetricsWindowParams,
): Promise<z.infer<typeof metricsOverviewSchema>> {
  const response = await http.request({
    method: "GET",
    path: "/admin/metrics/overview",
    query: { from: params.from, to: params.to, currency: params.currency },
  });
  return parseOrThrow(metricsOverviewSchema, response);
}

export async function getTopProducts(
  http: AdminHttp,
  params: MetricsWindowParams & { readonly limit?: number },
): Promise<readonly z.infer<typeof topProductSchema>[]> {
  const response = await http.request({
    method: "GET",
    path: "/admin/metrics/top-products",
    query: {
      from: params.from,
      to: params.to,
      currency: params.currency,
      limit: params.limit,
    },
  });
  return parseOrThrow(z.array(topProductSchema), response);
}

export async function getLowStock(
  http: AdminHttp,
  limit?: number,
): Promise<readonly z.infer<typeof lowStockVariantSchema>[]> {
  const response = await http.request({
    method: "GET",
    path: "/admin/metrics/low-stock",
    query: { limit },
  });
  return parseOrThrow(z.array(lowStockVariantSchema), response);
}

export async function getRecentOrders(
  http: AdminHttp,
  limit?: number,
): Promise<readonly z.infer<typeof recentOrderSchema>[]> {
  const response = await http.request({
    method: "GET",
    path: "/admin/metrics/recent-orders",
    query: { limit },
  });
  return parseOrThrow(z.array(recentOrderSchema), response);
}
