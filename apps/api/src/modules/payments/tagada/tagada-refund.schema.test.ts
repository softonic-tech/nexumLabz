import { describe, expect, it } from "vitest";

import { tagadaRefundResultSchema } from "./tagada-refund.schema";

/**
 * The refund response is `unknown` on the SDK side and uncaptured in the wild,
 * so these tests pin the two properties that actually matter:
 *
 *   1. every shape we think plausible yields the id;
 *   2. every shape we did NOT think of yields `null` instead of throwing.
 *
 * Property 2 is the load-bearing one. This parse runs AFTER the money has moved
 * at TagadaPay and BEFORE our ledger row is written, so a throw here is a refund
 * that happened at the provider and never happened in our database.
 */
describe("tagadaRefundResultSchema", () => {
  it("reads a top-level id", () => {
    expect(tagadaRefundResultSchema.parse({ id: "ref_1" })).toEqual({
      providerRefundId: "ref_1",
    });
  });

  it("reads a nested refund.id", () => {
    expect(tagadaRefundResultSchema.parse({ refund: { id: "ref_2" } })).toEqual({
      providerRefundId: "ref_2",
    });
  });

  it("reads the first element of a refunds array", () => {
    // We only ever send one payment id, so element zero is the refund we asked
    // for. Plausible because the REQUEST takes an array.
    expect(
      tagadaRefundResultSchema.parse({
        refunds: [{ id: "ref_3" }, { id: "ref_4" }],
      }),
    ).toEqual({ providerRefundId: "ref_3" });
  });

  it("ignores unknown sibling fields rather than rejecting them", () => {
    // Recorded deviation: tolerant, not `.strict()`. An additive vendor field
    // must not break a refund that already succeeded.
    expect(
      tagadaRefundResultSchema.parse({
        id: "ref_5",
        somethingTagadaAddedLater: { nested: true },
      }),
    ).toEqual({ providerRefundId: "ref_5" });
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a bare string", "ref_6"],
    ["a number", 7],
    ["an array", [{ id: "ref_8" }]],
    ["an empty object", {}],
    ["an unrecognised envelope", { data: { object: { id: "ref_9" } } }],
    ["an empty refunds array", { refunds: [] }],
  ])("yields null for %s without throwing", (_label, input: unknown) => {
    expect(tagadaRefundResultSchema.parse(input)).toEqual({ providerRefundId: null });
  });

  it("rejects an empty or blank id rather than storing a useless handle", () => {
    // An empty provider id in the ledger reads as "we have a handle" while
    // being unusable, which is worse than an honest null.
    expect(tagadaRefundResultSchema.parse({ id: "" })).toEqual({ providerRefundId: null });
    expect(tagadaRefundResultSchema.parse({ id: "   " })).toEqual({ providerRefundId: null });
  });

  it("trims surrounding whitespace off an otherwise valid id", () => {
    expect(tagadaRefundResultSchema.parse({ id: "  ref_10  " })).toEqual({
      providerRefundId: "ref_10",
    });
  });

  it("refuses an unbounded id rather than passing it to a database column", () => {
    expect(tagadaRefundResultSchema.parse({ id: "r".repeat(129) })).toEqual({
      providerRefundId: null,
    });
    expect(tagadaRefundResultSchema.parse({ id: "r".repeat(128) })).toEqual({
      providerRefundId: "r".repeat(128),
    });
  });

  it("does not accept a non-string id", () => {
    expect(tagadaRefundResultSchema.parse({ id: 12345 })).toEqual({ providerRefundId: null });
  });
});
