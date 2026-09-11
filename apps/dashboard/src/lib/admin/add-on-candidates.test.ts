import { beforeEach, describe, expect, it, vi } from "vitest";

const { listProducts } = vi.hoisted(() => ({ listProducts: vi.fn() }));
vi.mock("./api", () => ({ listProducts }));

const { loadAddOnCandidates } = await import("./add-on-candidates");

import type { AdminHttp } from "./http";

const http = {} as AdminHttp;

function row(
  id: string,
  slug: string,
  listed: boolean,
  translations: readonly { locale: string; name: string }[] = [
    { locale: "es", name: `${slug} es` },
    { locale: "en", name: `${slug} en` },
  ],
) {
  return { id, slug, listed, translations };
}

beforeEach(() => {
  // Braced: an arrow returning the mock is read by Vitest as a teardown callback.
  listProducts.mockReset();
});

describe("loadAddOnCandidates", () => {
  it("offers only the products marked as add-ons", async () => {
    listProducts.mockResolvedValue({
      items: [row("a", "agua", false), row("b", "creatina", true)],
    });

    const result = await loadAddOnCandidates(http, "es");

    expect(result.map((candidate) => candidate.slug)).toEqual(["agua"]);
  });

  it("never offers the product being edited", async () => {
    // A page cannot offer itself, and listing it only invites the 400 the
    // service answers with.
    listProducts.mockResolvedValue({
      items: [row("a", "agua", false), row("self", "creatina", false)],
    });

    const result = await loadAddOnCandidates(http, "es", "self");

    expect(result.map((candidate) => candidate.id)).toEqual(["a"]);
  });

  it("names each candidate in the operator's locale", async () => {
    listProducts.mockResolvedValue({ items: [row("a", "agua", false)] });

    expect((await loadAddOnCandidates(http, "en"))[0]?.name).toBe("agua en");
    expect((await loadAddOnCandidates(http, "es"))[0]?.name).toBe("agua es");
  });

  it("falls back to another translation, then to the slug", async () => {
    listProducts.mockResolvedValue({
      items: [
        row("a", "agua", false, [{ locale: "es", name: "Agua" }]),
        row("b", "jeringas", false, []),
      ],
    });

    const result = await loadAddOnCandidates(http, "en");

    // No English translation — the Spanish one still names it better than an id.
    expect(result[0]?.name).toBe("Agua");
    // No translation at all — the slug is always present and always unique.
    expect(result[1]?.name).toBe("jeringas");
  });

  it("returns nothing rather than throwing when the catalogue read fails", async () => {
    // The create page had no failure mode before the picker existed, and a
    // picker is not worth giving it one.
    listProducts.mockRejectedValue(new Error("API request failed (503)"));

    await expect(loadAddOnCandidates(http, "es")).resolves.toEqual([]);
  });
});
