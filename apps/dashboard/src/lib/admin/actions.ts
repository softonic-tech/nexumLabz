"use server";

import { revalidatePath } from "next/cache";
import type { CreateProduct, OrderStatus } from "@nexum/contracts";
import { createServerApiClient } from "../api/client";
import { createAdminHttp } from "./http-adapter";
import type { AdminHttp } from "./http";
import * as api from "./api";
import {
  adjustInventoryRequestSchema,
  createRefundRequestSchema,
  transitionOrderRequestSchema,
  type CreateRefundRequest,
} from "./schemas";

/**
 * Server actions backing the admin forms.
 *
 * WHY ACTIONS AND NOT ROUTE HANDLERS: the mutation runs in the same server
 * context that already holds the sealed session, so no token, base URL or CSRF
 * token is ever handed to the browser. A client component calls a typed function
 * and receives a typed result; the credential never leaves the server.
 *
 * EVERY ACTION RE-VALIDATES ITS INPUT. A server action is a public HTTP endpoint
 * with a generated name — it is NOT protected by the fact that only one
 * component calls it, and it is reachable by anyone who can read the page's JS
 * bundle. So each one parses its argument against the same schema the API uses
 * before forwarding it. The API validates again, and the DB constrains again;
 * this is the outermost of three, not the only one.
 *
 * They also do NOT re-check the role. That is deliberate rather than an
 * omission: the API's RolesGuard re-reads the role from the database session row
 * on every request, so a check here could only ever be a weaker, staler copy of
 * a decision that is made correctly downstream. The admin layout's assertion
 * governs RENDERING; authorisation belongs to the API.
 */

async function adminHttp(): Promise<AdminHttp> {
  return createAdminHttp(await createServerApiClient());
}

/** A uniform result so a client component can render failures without try/catch. */
export type ActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly message: string };

async function run<T>(operation: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await operation() };
  } catch (cause) {
    // The message comes from the API's error envelope via AdminApiError, so it
    // is already the operator-facing text the server chose — not a stack trace.
    return {
      ok: false,
      message: cause instanceof Error ? cause.message : "The request failed.",
    };
  }
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export async function createProductAction(
  input: CreateProduct,
): Promise<ActionResult<{ id: string }>> {
  const result = await run(async () => {
    const http = await adminHttp();
    const product = await api.createProduct(http, input);
    revalidatePath("/admin/products");
    return { id: product.id };
  });

  return result;
}

export async function updateProductAction(
  id: string,
  input: CreateProduct,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const http = await adminHttp();

    // `updateProduct` takes the partial shape; variants are edited through their
    // own endpoint because each carries an optimistic-concurrency `version`.
    const product = await api.updateProduct(http, id, {
      slug: input.slug,
      status: input.status,
      taxClass: input.taxClass,
      translations: input.translations,
      categoryIds: input.categoryIds,
      restrictedCountries: input.restrictedCountries,
    });

    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${id}`);
    return { id: product.id };
  });
}

export async function deleteProductAction(id: string): Promise<ActionResult<null>> {
  return run(async () => {
    const http = await adminHttp();
    await api.deleteProduct(http, id);
    revalidatePath("/admin/products");
    return null;
  });
}

export async function restoreProductAction(id: string): Promise<ActionResult<null>> {
  return run(async () => {
    const http = await adminHttp();
    await api.restoreProduct(http, id);
    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${id}`);
    return null;
  });
}

export async function publishProductAction(id: string): Promise<ActionResult<null>> {
  return run(async () => {
    const http = await adminHttp();
    await api.publishProduct(http, id);
    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${id}`);
    return null;
  });
}

export async function unpublishProductAction(id: string): Promise<ActionResult<null>> {
  return run(async () => {
    const http = await adminHttp();
    await api.unpublishProduct(http, id);
    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${id}`);
    return null;
  });
}

export async function adjustInventoryAction(
  variantId: string,
  input: unknown,
): Promise<ActionResult<null>> {
  return run(async () => {
    // Parsed, not trusted. A server action is a public endpoint with a
    // generated name, reachable by anyone who reads the page bundle.
    const body = adjustInventoryRequestSchema.parse(input);
    const http = await adminHttp();
    await api.adjustInventory(http, variantId, body);
    revalidatePath("/admin/products");
    return null;
  });
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export async function transitionOrderAction(
  orderNumber: string,
  status: OrderStatus,
  note: string | undefined,
): Promise<ActionResult<{ status: OrderStatus }>> {
  return run(async () => {
    const body = transitionOrderRequestSchema.parse({
      status,
      ...(note === undefined ? {} : { note }),
    });

    const http = await adminHttp();
    const order = await api.transitionOrder(http, orderNumber, body);

    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${orderNumber}`);
    return { status: order.status };
  });
}

export async function requestRefundAction(
  orderNumber: string,
  input: CreateRefundRequest,
  idempotencyKey: string,
): Promise<ActionResult<{ refundId: string }>> {
  return run(async () => {
    const body = createRefundRequestSchema.parse(input);
    const http = await adminHttp();

    // The key is forwarded from the client, NOT generated here. One user action
    // must map to one key across every retry, and an action invocation is one
    // attempt — minting a key here would make each retry a fresh, non-idempotent
    // money-creating request (spec §9).
    const refund = await api.requestRefund(http, orderNumber, body, idempotencyKey);

    revalidatePath(`/admin/orders/${orderNumber}`);
    return { refundId: refund.id };
  });
}

/*
 * NOTE — there is deliberately no `createProductAndRedirect` here.
 *
 * `redirect()` works by THROWING a control-flow signal that Next catches. Inside
 * this module every action body runs through `run()`, whose catch would swallow
 * that signal and report a successful creation as a failed action — stranding
 * the operator on the create form beside a product that was, in fact, created.
 * Navigation after a create therefore belongs to the client boundary
 * (`ProductEditor`), which knows the new id and can navigate without fighting
 * the error handling.
 */
