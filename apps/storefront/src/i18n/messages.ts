import { z } from "zod";
import type { Locale } from "@nexum/contracts";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import fr from "../../messages/fr.json";
import nl from "../../messages/nl.json";

/**
 * The storefront's message catalogs, loaded STATICALLY and checked twice.
 *
 * WHAT THIS REPLACES. `request.ts` used to end with:
 *
 * ```ts
 * messages: (await import(`../../messages/${locale}.json`)).default
 * ```
 *
 * A template-literal specifier is unresolvable to TypeScript, so that import
 * evaluated to `any` and `.default` was an unchecked member access on it. The
 * ENTIRE user-facing string catalog therefore entered the app as `any`, with no
 * validation, and was handed straight to next-intl. A renamed or malformed entry
 * could not fail the build; it surfaced as `undefined` rendered into a page.
 *
 * It also made the `src/` ↔ `messages/` coupling invisible: CLAUDE.md records
 * that separating the two leaves typecheck and lint green while every page 500s,
 * and a dynamic specifier is precisely why nothing could see it.
 *
 * THE TWO CHECKS.
 *
 * 1. COMPILE TIME — `satisfies Record<Locale, MessageCatalog>` below. Spanish is
 *    the source of truth, so `MessageCatalog` is `typeof es`; English must be
 *    assignable to it. A key added to one catalog and not the other, a leaf
 *    demoted from a string to a number, or a locale missing from the map is now
 *    a BUILD ERROR. Because the imports are static, a missing `messages/`
 *    directory is a build error too — the invariant is mechanical instead of
 *    documented.
 *
 * 2. RUNTIME — `loadMessages` parses the catalog through `messageCatalogSchema`
 *    before returning it. The compile-time check reasons about the JSON that was
 *    on disk when tsc ran; this one reasons about the JSON actually in the
 *    bundle, which is the value next-intl will read.
 *
 * All locales are imported eagerly rather than lazily. There are only three, this
 * module is only ever pulled in by `i18n/request.ts` (server-side), and the cost
 * of the alternative was an untyped, unvalidated boundary.
 */

/**
 * One node of a message tree: a translated string, a list of nodes (FAQ entries,
 * legal clauses — read back through `t.raw()`), or a nested namespace.
 *
 * Explicitly `readonly` because nothing may mutate a catalog; next-intl holds
 * the same object for the lifetime of the request.
 */
export type MessageNode = string | readonly MessageNode[] | { readonly [key: string]: MessageNode };

/**
 * Structural validation of a message tree.
 *
 * The annotation is required — `z.lazy` cannot infer its own recursion — and the
 * input parameter is `unknown` on purpose: the value being checked is a parsed
 * JSON blob whose shape is not known until this schema has run. Writing
 * `z.ZodType<MessageNode>` would default the input to `MessageNode` and assert
 * the very thing the parse exists to establish.
 */
const messageNodeSchema: z.ZodType<MessageNode, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.union([z.string(), z.array(messageNodeSchema), z.record(messageNodeSchema)]),
);

/** A whole catalog: a namespace map whose leaves are message nodes. */
export const messageCatalogSchema = z.record(messageNodeSchema);

/**
 * The catalog shape every locale must provide.
 *
 * Spanish is the reference catalog: it is the language the strings were first
 * written in, so it is the one whose completeness is not in question. (The
 * ROUTING default is English since November 2026 — that changes which catalog
 * `/` serves, not which one every other catalog is checked against.)
 */
export type MessageCatalog = typeof es;

/**
 * Every catalog, keyed by locale.
 *
 * `satisfies` rather than a type annotation so the concrete object type — and
 * with it the exact key set of each catalog — survives for callers, while the
 * per-locale parity check still runs.
 */
const catalogs = { es, en, fr, nl } satisfies Record<Locale, MessageCatalog>;

/**
 * Expand union failures down to the leaf that actually failed.
 *
 * A `z.union` reports ONE issue at the point the union was tried — for a
 * catalog that is `{"cart":{"total":42}}` that is `cart`, not `cart.total`,
 * because every branch failed somewhere below it. The real path is inside
 * `unionErrors`, nested once per level of the tree. Flattening it is the
 * difference between an error that names the broken key and one that names the
 * namespace it happens to live in.
 */
function flattenIssues(issues: readonly z.ZodIssue[]): z.ZodIssue[] {
  return issues.flatMap((issue) =>
    issue.code === "invalid_union"
      ? flattenIssues(issue.unionErrors.flatMap((error) => error.issues))
      : [issue],
  );
}

/** Thrown when a catalog in the bundle is not a message tree. */
export class MessageCatalogError extends Error {
  readonly locale: Locale;

  constructor(locale: Locale, issues: readonly z.ZodIssue[]) {
    const seen = new Set<string>();
    const detail = flattenIssues(issues)
      // Deepest first: the leaf is the actionable location, the namespaces above
      // it are just the path the parser took to get there.
      .sort((a, b) => b.path.length - a.path.length)
      .map((issue) => issue.path.join(".") || "<root>")
      .filter((path) => (seen.has(path) ? false : seen.add(path) !== undefined))
      .slice(0, 5)
      .join(", ");

    super(`Message catalog for locale "${locale}" is malformed at: ${detail}`);
    this.name = "MessageCatalogError";
    this.locale = locale;
  }
}

/**
 * The validated catalog for one locale.
 *
 * The parsed value is deliberately NOT what is returned. `messageCatalogSchema`
 * describes the shape every catalog shares, so its output type is the widened
 * `Record<string, MessageNode>` — returning it would throw away the precise
 * namespace-and-key type that `MessageCatalog` gives callers, and would hand
 * next-intl a rebuilt copy of an object it can have for free. The parse is a
 * GATE: if it passes, the statically-typed import is known to match the bytes,
 * and that is the value handed on.
 *
 * Throwing (rather than falling back to an empty catalog) is the correct failure
 * mode: an empty catalog renders every string on the page as its own key, which
 * looks like a styling bug and reaches production.
 */
export function loadMessages(locale: Locale): MessageCatalog {
  const catalog = catalogs[locale];
  const parsed = messageCatalogSchema.safeParse(catalog);
  if (!parsed.success) {
    throw new MessageCatalogError(locale, parsed.error.issues);
  }
  return catalog;
}
