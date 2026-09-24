import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { FREE_SHIPPING_THRESHOLD_MINOR } from "./free-shipping-threshold";

/**
 * The storefront's header marquee PROMISES free shipping over a figure, as
 * plain copy. The rule itself lives in `shipping_rate.freeOverSubtotal`, which
 * the seeds write from `FREE_SHIPPING_THRESHOLD_MINOR`. Nothing else connects
 * the two, so this test does: change the seeded threshold without the copy (or
 * the reverse) and the site would once again promise something checkout does
 * not do.
 */
const MESSAGES_DIR = path.resolve(__dirname, "../../../storefront/messages");

function marqueeItems(locale: "es" | "en"): string[] {
  const raw: unknown = JSON.parse(readFileSync(path.join(MESSAGES_DIR, `${locale}.json`), "utf8"));
  if (typeof raw !== "object" || raw === null || !("marquee" in raw)) {
    throw new Error(`${locale}.json has no marquee`);
  }
  const marquee: unknown = raw.marquee;
  if (typeof marquee !== "object" || marquee === null || !("items" in marquee)) {
    throw new Error(`${locale}.json marquee has no items`);
  }
  const items: unknown = marquee.items;
  if (!Array.isArray(items) || !items.every((item) => typeof item === "string")) {
    throw new Error(`${locale}.json marquee.items is not a string array`);
  }
  return items;
}

/** Every euro figure the copy states, in minor units: "250 €" / "€250" → 25000. */
function euroFiguresIn(text: string): number[] {
  const figures: number[] = [];
  for (const match of text.matchAll(/(\d+)\s*€|€\s*(\d+)/g)) {
    const digits = match[1] ?? match[2];
    if (digits !== undefined) figures.push(Number(digits) * 100);
  }
  return figures;
}

describe("FREE_SHIPPING_THRESHOLD_MINOR", () => {
  it("is €250.00 — the figure the client asked for", () => {
    expect(FREE_SHIPPING_THRESHOLD_MINOR).toBe(25_000);
  });

  it.each(["es", "en"] as const)(
    "matches the free-shipping figure the %s marquee promises",
    (locale) => {
      const freeShippingCopy = marqueeItems(locale).filter((item) =>
        /envío gratuito|envío gratis|free shipping|free delivery/i.test(item),
      );

      expect(freeShippingCopy).toHaveLength(1);
      expect(euroFiguresIn(freeShippingCopy[0] ?? "")).toEqual([FREE_SHIPPING_THRESHOLD_MINOR]);
    },
  );
});
