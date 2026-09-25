import {
  errorEnvelopeSchema,
  type ErrorCode,
  type ErrorEnvelope,
  type FieldError,
  type StockShortage,
} from "@nexum/contracts";
import type { z } from "zod";

/**
 * The `error` member of the platform envelope, taken FROM the contract type
 * rather than restated.
 *
 * Restating it as `{ code; message; requestId; fields?: FieldError[] }` looked
 * identical and was not: `fields` is `.optional()` in the schema, so its parsed
 * type is `FieldError[] | undefined`, and under `exactOptionalPropertyTypes` a
 * property that may hold `undefined` is a different type from one that may be
 * absent. Deriving it means the two cannot drift again.
 */
type ErrorEnvelopeBody = ErrorEnvelope["error"];

/**
 * What `ApiError` needs from an envelope: everything except `timestamp`, which
 * belongs to the log line rather than to the exception.
 *
 * `fields` is written `| undefined` explicitly. Under
 * `exactOptionalPropertyTypes` a property that MAY HOLD `undefined` is a
 * different type from one that may be ABSENT, and `errorEnvelopeSchema`'s
 * `.optional()` produces the former — so a plain `fields?: FieldError[]` here
 * would reject the very value this class is constructed from.
 */
export interface ApiErrorDetail {
  readonly code: ErrorCode;
  readonly message: string;
  readonly requestId: string;
  readonly fields?: readonly FieldError[] | undefined;
  /**
   * The domain sub-code, when the API attached one. Spelled `| undefined` for
   * the same reason `fields` is: the schema's `.optional()` produces a property
   * that may HOLD undefined, not one that may be absent.
   */
  readonly reason?: string | undefined;
  /** Which variant a stock refusal ran short on. `| undefined` as above. */
  readonly shortage?: StockShortage | undefined;
}

/**
 * The transport every storefront → platform-API call goes through.
 *
 * It generalises exactly one file — `order-status.ts`, which was the first and
 * for a long time the only client — and keeps its properties rather than
 * inventing new ones:
 *
 *  * the response body is captured as `unknown` and PARSED, never asserted, so a
 *    drifted API shape fails at the boundary instead of rendering something
 *    plausible off a field that no longer means what it did;
 *  * a non-2xx becomes a typed `ApiError` carrying the platform's error envelope,
 *    so callers branch on `code` (a closed enum) rather than on a human-facing
 *    message or on a bare status;
 *  * nothing here knows about React, cookies or routing. It is a function from a
 *    request description to a parsed value.
 *
 * There is no `ApiResult`-style ok/error union as the dashboard's BFF client
 * uses. That client is server-only and renders an error state for every call
 * site; storefront callers are a mix of server components (which want a thrown
 * error to reach `error.tsx`) and event handlers, and the established pattern
 * here throws.
 */

/**
 * The API applies this prefix to every routed endpoint via `setGlobalPrefix`
 * (`API_GLOBAL_PREFIX` in `apps/api/src/common/api-paths.ts`). It is spelled out
 * here rather than imported because a `scope:web` app may not depend on a
 * `scope:server` one — the Nx boundary that keeps Prisma out of this bundle. The
 * cost of that boundary is this one duplicated string; every `.strict()` parse
 * downstream and the storefront-e2e smoke fail loudly if it goes stale.
 */
export const API_VERSION_PREFIX = "v1";

/**
 * Where the API lives, from the perspective of whoever is asking.
 *
 * A server component runs inside our own network and should reach the API
 * directly — through a service name, a container host, or localhost — without a
 * round trip out to the public edge and back. A browser can only ever use the
 * public origin, and can only ever see `NEXT_PUBLIC_*` variables because those
 * are the only ones Next inlines into the client bundle.
 *
 * `API_INTERNAL_URL` therefore wins on the server and is invisible in the
 * browser. It falls back to the public URL so a plain `pnpm dev` with one
 * variable set still works; what it must never do is silently succeed with no
 * configuration at all, which is why the last branch throws.
 */
export function apiOrigin(): string {
  if (typeof window !== "undefined") {
    const publicUrl = process.env.NEXT_PUBLIC_API_URL;
    if (!publicUrl) throw new Error("NEXT_PUBLIC_API_URL is not set");
    return publicUrl;
  }

  const internalUrl = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL;
  if (!internalUrl) {
    throw new Error("Neither API_INTERNAL_URL nor NEXT_PUBLIC_API_URL is set");
  }
  return internalUrl;
}

/**
 * A non-2xx response, with the platform's error envelope attached when the body
 * carried one.
 *
 * `code` is the field callers should switch on. It is `null` only when the
 * response was not a recognisable envelope at all — a proxy's HTML 502, a body
 * truncated mid-flight — which is itself information: it means the failure did
 * not come from our API's exception filter.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | null;
  readonly requestId: string | null;
  readonly fields: readonly FieldError[];
  /**
   * The domain sub-code that narrows `code`, or `null` when the failure did not
   * carry one.
   *
   * `code` is a closed platform-wide enum, and that is precisely why it cannot
   * carry this: every coupon refusal is VALIDATION_FAILED, so "your basket is
   * below the minimum" and "that code expired" are indistinguishable without
   * it — one is fixable by adding an item, the other never is.
   *
   * PARSE it, do not render it. `discountFailureReasonSchema.safeParse(err.reason)`
   * gives a closed union to switch on against `messages/{es,en}.json`; the raw
   * string is an identifier written for a machine, in one language, and is free
   * to gain members without a client deploy.
   */
  readonly reason: string | null;
  /**
   * Which variant an OUT_OF_STOCK refusal ran short on and how many are left,
   * or `null` when the API did not say. Already PARSED — the envelope is read
   * through `errorEnvelopeSchema`, whose `shortage` is `stockShortageSchema` —
   * so a caller may use it as data: resolve the name from its own catalog, in
   * its own locale, and render its own translated sentence. The `message`
   * beside it stays unrenderable.
   */
  readonly shortage: StockShortage | null;

  constructor(status: number, envelope: ApiErrorDetail | null) {
    super(
      envelope === null
        ? `API request failed (${status})`
        : `API request failed (${status} ${envelope.code}): ${envelope.message}`,
    );
    this.name = "ApiError";
    this.status = status;
    this.code = envelope?.code ?? null;
    this.requestId = envelope?.requestId ?? null;
    this.fields = envelope?.fields ?? [];
    this.reason = envelope?.reason ?? null;
    this.shortage = envelope?.shortage ?? null;
  }

  /** True for the one status that means "this resource does not exist", not "it broke". */
  get isNotFound(): boolean {
    return this.status === 404;
  }
}

/** Narrowing helper — `instanceof` across module instances is the usual trap. */
export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Readonly<Record<string, QueryValue>>;

/**
 * A schema that PARSES an unknown input into `T`.
 *
 * All three type arguments are spelled out, and each one is load-bearing.
 *
 * The OUTPUT is the generic — not the schema — because a generic constrained to
 * `z.ZodTypeAny` (which is `ZodType<any, any, any>`) makes `schema.parse()`
 * evaluate to `any` inside this module. Call sites still looked correct, since
 * `z.infer<S>` resolves against the concrete schema there, but an `any` was
 * flowing through the transport itself where no rule could see it.
 *
 * The INPUT is `unknown`, not `T`. `z.ZodType<T>` defaults its input parameter
 * to `T`, which demands a schema whose input and output are identical — so every
 * schema carrying `.default()`, `.transform()` or a `Minor` brand (i.e. every
 * money field in the contracts) would be rejected at the call site with an
 * inscrutable variance error. `unknown` states what is actually true: the value
 * came off the wire and its shape is not known until this schema has run.
 *
 * Identical in meaning to `Schema<T>` in the dashboard's client; the two apps
 * share no code by design (`@/*` is app-local), so they share the reasoning.
 */
export type Schema<T> = z.ZodType<T, z.ZodTypeDef, unknown>;

export interface ApiRequestOptions<T> {
  /** Path BELOW the version prefix, leading slash included: `/products`. */
  readonly path: string;
  /** Parses the success body. `.strict()` schemas from @nexum/contracts, always. */
  readonly schema: Schema<T>;
  readonly method?: HttpMethod;
  readonly query?: QueryParams;
  /** Serialised as JSON. Absent (not `undefined`) when there is no body. */
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  /** Mutually exclusive with `revalidate`/`tags` — Next rejects both together. */
  readonly cache?: RequestCache;
  readonly revalidate?: number;
  readonly tags?: readonly string[];
  readonly signal?: AbortSignal;
}

export interface ApiResponse<T> {
  readonly data: T;
  /**
   * Kept because one response header is load-bearing: the cart API mints the
   * guest cart token into `x-cart-token` and never into the body.
   */
  readonly headers: Headers;
  readonly status: number;
}

/** Build the absolute URL for a versioned API path. Exported for tests. */
export function apiUrl(path: string, query: QueryParams = {}): string {
  const url = new URL(`/${API_VERSION_PREFIX}${path}`, apiOrigin());
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * Issue one request and parse its response.
 *
 * The `?? {}` spreads are not cosmetic: a key present with the value `undefined`
 * is not the same as an absent key once it reaches `fetch` (Next reads
 * `init.cache` and `init.next` by presence), and passing `signal: undefined`
 * aborts nothing but does defeat request deduplication.
 */
export async function apiRequest<T>(
  options: ApiRequestOptions<T>,
): Promise<ApiResponse<T>> {
  const url = apiUrl(options.path, options.query ?? {});

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
    ...(options.headers ?? {}),
  };

  const next =
    options.revalidate === undefined && options.tags === undefined
      ? undefined
      : {
          ...(options.revalidate === undefined ? {} : { revalidate: options.revalidate }),
          ...(options.tags === undefined ? {} : { tags: [...options.tags] }),
        };

  const res = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    ...(options.cache === undefined ? {} : { cache: options.cache }),
    ...(next === undefined ? {} : { next }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  if (!res.ok) {
    throw new ApiError(res.status, await readErrorEnvelope(res));
  }

  // `res.json()` is typed `any` by the DOM lib; capture as `unknown` and earn
  // the type by parsing.
  const data: unknown = await res.json();
  return { data: options.schema.parse(data), headers: res.headers, status: res.status };
}

/**
 * Read the error envelope, tolerating a body that is not one.
 *
 * A failing response is the LEAST trustworthy body in the system — it can come
 * from a load balancer, a CDN error page or a connection that died mid-JSON — so
 * every failure mode here degrades to `null` rather than throwing a second,
 * more confusing error on top of the first.
 */
export async function readErrorEnvelope(
  res: Response,
): Promise<ErrorEnvelopeBody | null> {
  try {
    const body: unknown = await res.json();
    const parsed = errorEnvelopeSchema.safeParse(body);
    return parsed.success ? parsed.data.error : null;
  } catch {
    return null;
  }
}
