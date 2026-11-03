import { afterEach, describe, expect, it, vi } from "vitest";
import { productRating, productReviews, reviewsShowcaseEnabled } from "./ratings";

/**
 * THE GUARANTEE THIS FILE EXISTS FOR: the review showcase (sample numbers for a
 * client preview) can never reach a production build. Invented reviews shown
 * to real shoppers are a banned practice in the EU, so the gate is tested as a
 * rule, not left to whoever configures the deployment.
 */
describe("product ratings", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("shows nothing by default — there is no review source yet", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(productRating("reta")).toBeNull();
    expect(productReviews("es")).toEqual([]);
  });

  it("NEVER shows the showcase in a production build, even with the flag set", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_REVIEWS_SHOWCASE", "1");
    expect(reviewsShowcaseEnabled()).toBe(false);
    expect(productRating("reta")).toBeNull();
    expect(productReviews("es")).toEqual([]);
  });

  it("shows the local showcase only in development with the flag", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_REVIEWS_SHOWCASE", "1");
    expect(productRating("reta")).toEqual({ average: 4.9, count: 883 });
    const other = productRating("bpc");
    expect(other?.average).toBeGreaterThanOrEqual(4.8);
    expect(productRating("bpc")).toEqual(other);
    expect(productReviews("es").length).toBeGreaterThan(0);
  });
});
