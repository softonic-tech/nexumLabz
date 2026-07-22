import { describe, expect, it } from "vitest";
import { z } from "zod";

import { asArray } from "@/lib/messages";

/**
 * The bridge between the message catalogue and typed rendering.
 *
 * `t.raw()` reaches into the raw catalogue and returns `unknown`. The code this
 * replaced wrote `value as T[]`, which asserted an element type nothing had
 * checked: a renamed or malformed entry in `messages/{es,en}.json` produced a
 * `map` over a non-array, or a list of objects missing the field the JSX read,
 * and the symptom was `undefined` deep inside a render — a 500 on a page whose
 * only change was a translation.
 *
 * So the contract under test is narrow and total: parse every element, keep what
 * conforms, drop what does not, and never throw. A catalogue mistake must cost
 * the page one FAQ entry, not the page.
 */

const entrySchema = z.object({ question: z.string(), answer: z.string() });

describe("asArray", () => {
  it("keeps the elements that conform", () => {
    const value: unknown = [
      { question: "¿Enviáis a Portugal?", answer: "Sí." },
      { question: "¿Tenéis COA?", answer: "En cada lote." },
    ];

    expect(asArray(entrySchema, value)).toEqual([
      { question: "¿Enviáis a Portugal?", answer: "Sí." },
      { question: "¿Tenéis COA?", answer: "En cada lote." },
    ]);
  });

  it("DROPS a malformed element instead of rendering `undefined` into the page", () => {
    const value: unknown = [
      { question: "Ok", answer: "Fine" },
      { question: "Missing its answer" },
      { answer: "Missing its question" },
      "not an object at all",
    ];

    expect(asArray(entrySchema, value)).toEqual([{ question: "Ok", answer: "Fine" }]);
  });

  it("collapses a non-array to an empty list rather than throwing", () => {
    // A catalogue key renamed from a list to a string must cost the page a
    // section, not a 500. Each of these is a shape `t.raw()` can return.
    expect(asArray(entrySchema, undefined)).toEqual([]);
    expect(asArray(entrySchema, null)).toEqual([]);
    expect(asArray(entrySchema, "a string")).toEqual([]);
    expect(asArray(entrySchema, { question: "an object", answer: "not a list" })).toEqual([]);
  });

  it("returns an empty list for an empty list", () => {
    expect(asArray(entrySchema, [])).toEqual([]);
  });

  it("infers the element type from the schema, so call sites need no type argument", () => {
    // The point of taking the schema rather than a type parameter: the static
    // type is EARNED by the parse instead of being asserted alongside it.
    const parsed = asArray(z.object({ label: z.string() }), [{ label: "Envíos" }]);
    const first = parsed.at(0);
    expect(first?.label).toBe("Envíos");
  });

  it("carries a schema's own transformation through", () => {
    // `.transform()` output, not input: whatever the schema produces is what the
    // render receives, so trimming or defaulting belongs in the schema.
    const trimmed = z.string().transform((value) => value.trim());
    expect(asArray(trimmed, ["  spaced  ", 7])).toEqual(["spaced"]);
  });
});
