import { describe, expect, it } from "vitest";

import { bpsToPercentInput, formatCommissionRate, percentToBps } from "./commission";

describe("percentToBps", () => {
  it("converts whole and decimal percentages exactly, with either separator", () => {
    expect(percentToBps("15")).toBe(1500);
    expect(percentToBps(" 15.5 ")).toBe(1550);
    expect(percentToBps("15,25")).toBe(1525);
    expect(percentToBps("0")).toBe(0);
    expect(percentToBps("100")).toBe(10_000);
  });

  it("rejects blanks, negatives, extra precision and anything above 100%", () => {
    for (const input of ["", "-1", "15.555", "100.01", "abc", "1e2"]) {
      expect(percentToBps(input)).toBeNull();
    }
  });
});

describe("bpsToPercentInput", () => {
  it("round-trips through percentToBps without trailing zeros", () => {
    for (const bps of [0, 1500, 1550, 1525, 10_000, 5]) {
      expect(percentToBps(bpsToPercentInput(bps))).toBe(bps);
    }
    expect(bpsToPercentInput(1500)).toBe("15");
    expect(bpsToPercentInput(1550)).toBe("15.5");
  });
});

describe("formatCommissionRate", () => {
  it("formats a rate for the active locale", () => {
    expect(formatCommissionRate(1500, "en")).toBe("15%");
    expect(formatCommissionRate(1550, "es")).toMatch(/^15,5\s%$/);
  });
});
