import { describe, expect, it } from "vitest";
import { buildProduct } from "@/test/catalog-fixtures";
import { articleMentionsProduct, literatureFor } from "./research";

describe("Liens entre articles, produits et publications", () => {
  const reta = buildProduct({ slug: "reta" });
  const pack = buildProduct({ slug: "cagrireta", kind: "PACK" });

  it("reconnaît les noms localisés et écarte les correspondances partielles", () => {
    expect(articleMentionsProduct("Rétatrutide et récepteurs", reta, "fr")).toBe(true);
    expect(articleMentionsProduct("El estudio de la retatrutida", reta, "es")).toBe(true);
    expect(articleMentionsProduct("Interprétation", reta, "fr")).toBe(false);
  });

  it("réserve les liens aux produits individuels publiés", () => {
    expect(articleMentionsProduct("Rétatrutide", pack, "fr")).toBe(false);
    expect(articleMentionsProduct("Rétatrutide", { ...reta, listed: false }, "fr")).toBe(false);
  });

  it("attribue aux packs les publications de leurs composants connus une seule fois", () => {
    expect(literatureFor(pack, [reta, reta])).toEqual(literatureFor(reta));
    expect(literatureFor(reta)).toHaveLength(2);
    expect(literatureFor(pack)).toEqual([]);
  });
});
