import type { z } from "zod";

/**
 * Validate next-intl `t.raw()` output as an array of `schema`, keeping only the
 * elements that parse and dropping any that do not.
 *
 * `t.raw()` reaches into the raw message catalog and returns `unknown`, so the
 * previous `value as T[]` asserted an element type that was never checked — a
 * renamed or malformed catalog entry would surface as `undefined` deep in the
 * render. Passing the element schema earns the type at runtime instead: a bad
 * entry is skipped, and a non-array collapses to an empty list. The element type
 * is inferred from the schema, so call sites stay `asArray(schema, value)` with
 * no separate type argument to keep in sync.
 */
export function asArray<S extends z.ZodTypeAny>(schema: S, value: unknown): z.infer<S>[] {
  if (!Array.isArray(value)) return [];
  const kept: z.infer<S>[] = [];
  for (const element of value) {
    const parsed = schema.safeParse(element);
    if (parsed.success) kept.push(parsed.data);
  }
  return kept;
}
