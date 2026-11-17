import { describe, expect, it } from "vitest";

import { clock, remainingUntil } from "./countdown";

const END = "2026-12-17T22:59:59.000Z";

describe("remainingUntil", () => {
  it("splits what is left into days and a clock", () => {
    const now = Date.parse(END) - ((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000;
    const remaining = remainingUntil(END, now);
    expect(remaining).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5 });
    expect(remaining === null ? null : clock(remaining)).toBe("03:04:05");
  });

  it("is null at and after the end", () => {
    expect(remainingUntil(END, Date.parse(END))).toBeNull();
    expect(remainingUntil(END, Date.parse(END) + 1)).toBeNull();
  });

  it("rounds a part-second down", () => {
    expect(remainingUntil(END, Date.parse(END) - 1500)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
  });
});
