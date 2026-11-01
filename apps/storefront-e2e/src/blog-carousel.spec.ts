import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * The home page's "latest posts" rail on a phone — spec 2026-09-24 §8.
 *
 * The client asked for EXACTLY ONE card on screen on mobile, with a swipe for
 * the next. That is a layout property (`.carousel--blog` in globals.css: a
 * full-width card, and a gap equal to the viewport's side padding so the next
 * card does not peek in), which no unit test can observe — only a real browser
 * laying the page out at a phone width can.
 *
 * NEEDS PUBLISHED POSTS. The section is hidden entirely when nothing is
 * published, so on a stack with an empty blog this spec SKIPS, saying why,
 * rather than failing on data it does not own. It needs at least two posts to
 * prove the swipe.
 */

const PHONE = { width: 390, height: 844 };

test.use({ viewport: PHONE });

/** Cards whose box intersects the visible width of the page at all. */
async function visibleCards(page: Page, cards: Locator): Promise<number> {
  const width = page.viewportSize()?.width ?? PHONE.width;
  let count = 0;
  for (const card of await cards.all()) {
    const box = await card.boundingBox();
    if (box !== null && box.x < width - 1 && box.x + box.width > 1) count += 1;
  }
  return count;
}

test.describe("home blog rail on mobile", () => {
  test("shows exactly one card, and a swipe brings the next one into view", async ({ page }) => {
    await page.goto("/es");

    const section = page.getByTestId("home-blog");
    test.skip((await section.count()) === 0, "No published posts on this stack — the section is hidden.");

    await section.scrollIntoViewIfNeeded();
    const cards = section.getByTestId("blog-card");
    const total = await cards.count();
    expect(total).toBeGreaterThan(0);

    // Exactly one card on screen, and fully on screen.
    await expect.poll(() => visibleCards(page, cards)).toBe(1);
    const firstBox = await cards.first().boundingBox();
    expect(firstBox).not.toBeNull();
    expect(firstBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((firstBox?.x ?? 0) + (firstBox?.width ?? Infinity)).toBeLessThanOrEqual(PHONE.width);

    test.skip(total < 2, "Only one published post — nothing to swipe to.");

    // A swipe is a horizontal scroll of the snap viewport.
    const viewport = section.locator(".carousel__viewport");
    await viewport.evaluate((element) => {
      element.scrollBy({ left: element.clientWidth, behavior: "instant" });
    });

    await expect.poll(() => visibleCards(page, cards)).toBe(1);
    const secondBox = await cards.nth(1).boundingBox();
    expect(secondBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((secondBox?.x ?? 0) + (secondBox?.width ?? Infinity)).toBeLessThanOrEqual(PHONE.width);
  });

  test("links to the full blog", async ({ page }) => {
    await page.goto("/es");
    const section = page.getByTestId("home-blog");
    test.skip((await section.count()) === 0, "No published posts on this stack — the section is hidden.");

    await section.getByRole("link", { name: /Ver todos los artículos/ }).click();
    await expect(page).toHaveURL(/\/blog$/);
    await expect(page.getByRole("heading", { level: 1, name: "Blog" })).toBeVisible();
  });
});
