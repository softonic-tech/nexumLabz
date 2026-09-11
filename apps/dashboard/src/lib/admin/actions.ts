"use server";

import { revalidatePath } from "next/cache";
import {
  offerEverywhereSchema,
  translateRequestSchema,
  updateProductSchema,
  type CreateProduct,
  type ErrorCode,
  type OfferEverywhereResult,
  type OrderStatus,
} from "@nexum/contracts";
import { createServerApiClient } from "../api/client";
import { createAdminHttp } from "./http-adapter";
import { AdminApiError, type AdminHttp } from "./http";
import * as api from "./api";
import {
  mergeTranslations,
  toTranslationTexts,
  translateCopyInputSchema,
  type ProductCopy,
} from "./translate-copy";
import {
  adjustInventoryRequestSchema,
  createDiscountRequestSchema,
  createRefundRequestSchema,
  transitionOrderRequestSchema,
  updateDiscountRequestSchema,
  type CreateDiscountRequest,
  type CreateRefundRequest,
  type UpdateDiscountRequest,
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

/**
 * The machine-readable half of a failure.
 *
 * `ErrorCode` is the platform's closed enum; `UNPARSEABLE_RESPONSE` is
 * `AdminApiError`'s own addition for a body this dashboard cannot read. `null`
 * means the throw was not an API failure at all (a zod refusal in the action
 * itself, a network object with no envelope), and a caller must fall back to a
 * generic message for it.
 */
export type ActionErrorCode = ErrorCode | "UNPARSEABLE_RESPONSE";

/**
 * A uniform result so a client component can render failures without try/catch.
 *
 * THE FAILURE BRANCH CARRIES THE CODE, and that is not decoration. `message` is
 * the API's own English — "A discount with code SAVE10 already exists." — written
 * for a log, not for an operator, and rendering it violates the repo's
 * never-show-a-server-message rule. A client that receives only `message` has no
 * way to obey that rule: it cannot tell a duplicate code (CONFLICT) from a
 * rejected value (VALIDATION_FAILED) from a revoked session (UNAUTHENTICATED),
 * so it either prints the server's string or says "something went wrong" to all
 * three. With `code` present it branches on a CLOSED enum against the message
 * catalog, and a new code becomes a compile error at the total `Record` that
 * maps them.
 *
 * `message` is KEPT, deliberately: existing callers (`ProductEditor`) still read
 * it, it is what a developer needs in a console or a bug report, and dropping it
 * would be a breaking change for no gain. New surfaces render `code`; `message`
 * is diagnostic.
 */
export type ActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: ActionErrorCode | null;
      /** The envelope's domain sub-code, or null. An identifier, never rendered. */
      readonly reason: string | null;
      /** Diagnostic. Server-authored English — do NOT render it to an operator. */
      readonly message: string;
    };

async function run<T>(operation: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await operation() };
  } catch (cause) {
    // Both halves survive the boundary: the code so a client can branch, the
    // message so a developer can read what actually happened.
    return {
      ok: false,
      code: cause instanceof AdminApiError ? cause.code : null,
      reason: cause instanceof AdminApiError ? cause.reason : null,
      message: cause instanceof Error ? cause.message : "The request failed.",
    };
  }
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

/**
 * What a create hands back.
 *
 * THE VARIANTS ARE RETURNED BECAUSE THE CALLER HAS FILES TO PLACE. An image
 * staged against a variant on the create form has no variant id to attach to
 * until this call returns — the ids are minted server-side — and the caller must
 * be able to say WHICH variant each file belongs to. The SKU travels with the id
 * so that mapping is done by the value the operator typed rather than by array
 * position, which the API is under no obligation to preserve.
 */
export interface CreatedProduct {
  readonly id: string;
  readonly variants: readonly { readonly id: string; readonly sku: string }[];
}

export async function createProductAction(
  input: CreateProduct,
): Promise<ActionResult<CreatedProduct>> {
  const result = await run(async () => {
    const http = await adminHttp();
    const product = await api.createProduct(http, input);
    revalidatePath("/admin/products");
    return {
      id: product.id,
      variants: product.variants.map((variant) => ({ id: variant.id, sku: variant.sku })),
    };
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
    //
    // DERIVED FROM THE SCHEMA, NOT RESTATED. This was a hand-written list of six
    // keys, and it silently omitted `listed` — so the sidebar's storefront-
    // visibility control did nothing at all on an existing product, and an
    // add-on could be created but never un-made. Parsing instead means a field
    // added to `createProductSchema` reaches the PATCH on its own, and one the
    // update shape does not accept fails loudly here rather than vanishing.
    //
    // `variants` is DELETED rather than destructured away, and rather than set to
    // undefined. `updateProductSchema` is `.strict()`, so the key is rejected
    // even carrying `undefined` — and a rest-sibling binding for a value nobody
    // reads is an unused variable the linter is right to flag.
    const updatable: Record<string, unknown> = { ...input };
    delete updatable["variants"];

    const product = await api.updateProduct(
      http,
      id,
      updateProductSchema.parse(updatable),
    );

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

/**
 * Offer this add-on on every existing product page.
 *
 * SEPARATE FROM THE SAVE, and called after it. The two are different writes with
 * different failure modes: the product itself saving is what the operator asked
 * for, and a failure to fan the add-on out across the catalogue must not be
 * reported as "the product was not saved" — it was. The caller surfaces the
 * counts, or the fan-out's own failure, without touching the save's result.
 *
 * Parsed, not trusted. A server action is a public endpoint with a generated
 * name, reachable by anyone who reads the page bundle.
 */
export async function offerProductEverywhereAction(
  id: string,
  input: unknown,
): Promise<ActionResult<OfferEverywhereResult>> {
  return run(async () => {
    const body = offerEverywhereSchema.parse(input);
    const http = await adminHttp();
    const result = await api.offerEverywhere(http, id, body);

    // Every product page's admin view now lists one more add-on, and the
    // storefront revalidation is enqueued API-side by the service itself.
    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${id}`);

    return result;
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
// Translation
// ---------------------------------------------------------------------------

/**
 * Machine-translate one product's copy into the locale the form is showing.
 *
 * A SERVER ACTION RATHER THAN A BROWSER FETCH, for two reasons that do not
 * overlap. The admin bearer is held server-side and stays there, as it does for
 * every other action in this file. And the endpoint behind it spends money at a
 * metered vendor per character: reachable from the browser it would be one
 * runaway effect away from an invoice, whereas here the vendor is only ever
 * addressed by a caller the API has already authenticated as an operator, with
 * the contract's ceilings applied before anything is sent.
 *
 * IT PREFILLS; IT NEVER SAVES. Nothing in this function writes a product row.
 * The operator reads what came back, edits it, and saves deliberately — a
 * machine translation of EU food-supplement copy going live unreviewed is a
 * compliance problem, not a convenience, and the form marks the filled fields
 * as unreviewed until a human touches them.
 */
export async function translateProductCopyAction(
  input: unknown,
): Promise<ActionResult<ProductCopy>> {
  const parsed = translateCopyInputSchema.safeParse(input);
  if (!parsed.success) {
    // No `reason`: the caller sent a shape this action does not accept, which
    // is a client bug rather than one of the closed states an operator can be
    // told something useful about.
    return {
      ok: false,
      code: "VALIDATION_FAILED",
      reason: null,
      message: "The translation request was rejected before it was sent.",
    };
  }

  const texts = toTranslationTexts(parsed.data.copy);
  if (texts.length === 0) {
    // ANSWERED WITHOUT A REQUEST. An all-blank source can only translate to
    // nothing, and the vendor bills for being asked. The form disables the
    // button in this state too; this is the half of the guard that survives a
    // caller who is not the form.
    return {
      ok: false,
      code: "VALIDATION_FAILED",
      reason: "EMPTY_SOURCE",
      message: "There is nothing to translate.",
    };
  }

  const body = translateRequestSchema.safeParse({
    source: parsed.data.from,
    target: parsed.data.to,
    texts,
  });
  if (!body.success) {
    // The contract's own ceilings — per text, per batch — reached before the
    // request rather than in the 400 that would come back from it.
    return {
      ok: false,
      code: "VALIDATION_FAILED",
      reason: null,
      message: "The copy is outside the bounds the translation endpoint accepts.",
    };
  }

  return run(async () => {
    const http = await adminHttp();
    const response = await api.translateCopy(http, body.data);
    // Blank fields were dropped on the way out; they come back blank rather
    // than carrying the source language's text into the other locale's box.
    return mergeTranslations(response.translations);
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

// ---------------------------------------------------------------------------
// Discounts
// ---------------------------------------------------------------------------

/**
 * Create a coupon.
 *
 * The argument is TYPED and still RE-PARSED. Typed so the one legitimate caller
 * cannot assemble a wrong shape; re-parsed because a server action is a public
 * HTTP endpoint with a generated name and the type annotation is erased at
 * runtime — anyone who can read the page bundle can invoke this with anything.
 * The API parses it a third time with the identical `.strict()` schema.
 */
export async function createDiscountAction(
  input: CreateDiscountRequest,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const body = createDiscountRequestSchema.parse(input);
    const http = await adminHttp();
    const discount = await api.createDiscount(http, body);
    revalidatePath("/admin/discounts");
    return { id: discount.id };
  });
}

/**
 * Update a coupon.
 *
 * `code` is absent from the body by construction — the schema has no such key
 * and it is `.strict()`, so an attempt to rename a live coupon is rejected here
 * as well as server-side. Renaming would invalidate every printed card and
 * affiliate link already carrying the old string.
 */
export async function updateDiscountAction(
  id: string,
  input: UpdateDiscountRequest,
): Promise<ActionResult<{ id: string }>> {
  return run(async () => {
    const body = updateDiscountRequestSchema.parse(input);
    const http = await adminHttp();
    const discount = await api.updateDiscount(http, id, body);
    revalidatePath("/admin/discounts");
    revalidatePath(`/admin/discounts/${id}`);
    return { id: discount.id };
  });
}

/** Archive a coupon. Soft: past redemptions reference it forever. */
export async function deleteDiscountAction(id: string): Promise<ActionResult<null>> {
  return run(async () => {
    const http = await adminHttp();
    await api.deleteDiscount(http, id);
    revalidatePath("/admin/discounts");
    revalidatePath(`/admin/discounts/${id}`);
    return null;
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

// ---------------------------------------------------------------------------
// Product media
// ---------------------------------------------------------------------------

/**
 * Issues the signed URL the browser uploads to.
 *
 * A SERVER ACTION because presigning needs the admin bearer, and that must not
 * reach the browser. The signed URL it returns carries its own authority and a
 * ten-minute expiry, so handing THAT to the browser is safe — it grants exactly
 * one PUT to exactly one object key.
 */
export async function createMediaUploadUrlAction(
  input: api.CreateUploadUrlInput,
): Promise<ActionResult<Awaited<ReturnType<typeof api.createMediaUploadUrl>>>> {
  return run(async () => {
    const http = await adminHttp();
    return api.createMediaUploadUrl(http, input);
  });
}

/**
 * Records an uploaded object against the product.
 *
 * Separate from the upload on purpose: the bytes are already in storage by the
 * time this runs, so a failure here leaves an orphaned object rather than a
 * half-written product. That is the cheaper of the two failures to clean up.
 */
export async function addProductMediaAction(
  productId: string,
  input: api.AddProductMediaInput,
): Promise<ActionResult<{ id: string }>> {
  const result = await run(async () => {
    const http = await adminHttp();
    await api.addProductMedia(http, productId, input);
    return { id: productId };
  });

  if (result.ok) {
    // The product page is server-rendered, so without this the new image would
    // not appear until a manual reload.
    revalidatePath(`/admin/products/${productId}`);
  }
  return result;
}

export async function removeProductMediaAction(
  productId: string,
  mediaId: string,
): Promise<ActionResult<{ id: string }>> {
  const result = await run(async () => {
    const http = await adminHttp();
    await api.removeProductMedia(http, productId, mediaId);
    return { id: productId };
  });

  if (result.ok) {
    revalidatePath(`/admin/products/${productId}`);
  }
  return result;
}
