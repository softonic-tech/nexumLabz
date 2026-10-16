import { describe, expect, it } from "vitest";

import { catalogKindQuery } from "./listing";

describe("catalogKindQuery", () => {
  it("keeps packs out of the unfiltered, unsearched catalogue", () => {
    expect(catalogKindQuery({ category: null, search: undefined })).toEqual({ kind: "SIMPLE" });
  });

  it("lets a category (including packs) and a search span every kind", () => {
    expect(catalogKindQuery({ category: "bundles", search: undefined })).toEqual({});
    expect(catalogKindQuery({ category: null, search: "pack" })).toEqual({});
  });

  it("keeps a page's fixed kind", () => {
    expect(catalogKindQuery({ category: null, search: undefined, fixedKind: "PACK" })).toEqual({ kind: "PACK" });
  });
});
