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
 *
 * The generic is the ELEMENT TYPE, not the schema. `S extends z.ZodTypeAny` is
 * `ZodType<any, any, any>`, so `parsed.data` evaluated to `any` inside this
 * function and an unchecked value was pushed into a typed array — the one thing
 * this helper exists to prevent, happening in its own body. Constraining the
 * INPUT side to `unknown` (rather than using the plain `z.ZodType<T>`, whose
 * input defaults to `T`) keeps every `.default()`/`.transform()` schema usable
 * here, which the catalog schemas rely on.
 */
export function asArray<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  const values: readonly unknown[] = value;
  const kept: T[] = [];
  for (const element of values) {
    const parsed = schema.safeParse(element);
    if (parsed.success) kept.push(parsed.data);
  }
  return kept;
}
