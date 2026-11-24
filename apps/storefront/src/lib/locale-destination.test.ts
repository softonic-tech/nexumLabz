import { afterEach, expect, it } from "vitest";
import { localeDestination } from "./locale-destination";

afterEach(() => {
  document.head.querySelectorAll('link[rel="alternate"]').forEach((link) => link.remove());
  window.history.replaceState({}, "", "/");
});

it("ouvre la traduction du guide et la page pays disponible", () => {
  expect(localeDestination("/how-to-read-a-coa", "en", "fr")).toBe("/comment-lire-un-coa");
  expect(localeDestination("/buy/belgium/bpc-157", "fr", "nl")).toBe("/buy/belgium/bpc-157");
  expect(localeDestination("/buy/belgium/bpc-157", "fr", "en")).toBe("/products/bpc-157");
});

it("conserve une recherche dans le catalogue", () => {
  window.history.replaceState({}, "", "/products?q=copper");
  expect(localeDestination("/products", "en", "nl")).toBe("/products?q=copper");
});

it("ouvre le blog si une traduction est absente et ignore les balises d’un autre article", () => {
  document.head.insertAdjacentHTML("beforeend", '<link rel="alternate" hreflang="fr" href="/fr/blog/reta">');
  expect(localeDestination("/blog/reta", "fr", "en")).toBe("/blog");
  expect(localeDestination("/blog/bpc", "fr", "en")).toBe("/blog/bpc");
  document.head.insertAdjacentHTML("beforeend", '<link rel="alternate" hreflang="en" href="/blog/reta">');
  expect(localeDestination("/blog/reta", "fr", "en")).toBe("/blog/reta");
});
