import { describe, expect, it } from "vitest";

import { activePromotion } from "./promotion.service";

const WINDOW = {
  PROMO_2X1_STARTS_AT: "2026-11-17T00:00:00+01:00",
  PROMO_2X1_ENDS_AT: "2026-12-17T23:59:59+01:00",
};

describe("activePromotion", () => {
  it("is null with no window configured", () => {
    expect(activePromotion({}, new Date("2026-11-20T12:00:00Z"))).toBeNull();
  });

  it("runs from the start, inclusive, to the end, exclusive", () => {
    expect(activePromotion(WINDOW, new Date("2026-11-16T22:59:59Z"))).toBeNull();
    expect(activePromotion(WINDOW, new Date("2026-11-16T23:00:00Z"))).toEqual({
      kind: "BUY_ONE_GET_ONE",
      startsAt: "2026-11-16T23:00:00.000Z",
      endsAt: "2026-12-17T22:59:59.000Z",
    });
    expect(activePromotion(WINDOW, new Date("2026-12-17T22:59:59Z"))).toBeNull();
  });
});
