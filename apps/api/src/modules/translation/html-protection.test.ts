import { describe, expect, it } from "vitest";
import { protectHtml, restoreHtml, withHtmlLang } from "./html-protection";

const DOC = [
  "<!DOCTYPE html>",
  '<html lang="es"><head><style>:root { --ink: #172b49; }</style></head>',
  "<body><h2>¿Qué es?</h2><p>Antioxidante.</p><script>console.log(1)</script></body></html>",
].join("\n");

describe("protectHtml / restoreHtml", () => {
  it("sends no CSS or script to the translator, and restores both byte-for-byte", () => {
    const { text, blocks } = protectHtml(DOC);
    expect(text).not.toContain("--ink");
    expect(text).not.toContain("console.log");
    expect(text).toContain('<style data-nx-keep="0"></style>');
    expect(text).toContain('<script data-nx-keep="1"></script>');

    const translated = text.replace("¿Qué es?", "What is it?").replace("Antioxidante.", "Antioxidant.");
    const restored = restoreHtml(translated, blocks);
    expect(restored).toContain("<style>:root { --ink: #172b49; }</style>");
    expect(restored).toContain("<script>console.log(1)</script>");
    expect(restored).toContain("What is it?");
  });

  it("tolerates the translator re-quoting or re-spacing a placeholder", () => {
    const { blocks } = protectHtml("<style>a{}</style><p>x</p>");
    expect(restoreHtml("<style data-nx-keep='0'> </style><p>y</p>", blocks)).toBe("<style>a{}</style><p>y</p>");
  });

  it("REFUSES a translation that lost, duplicated or invented a placeholder", () => {
    const { text, blocks } = protectHtml(DOC);
    expect(restoreHtml(text.replace('<style data-nx-keep="0"></style>', ""), blocks)).toBeNull();
    expect(restoreHtml(`${text}<style data-nx-keep="0"></style>`, blocks)).toBeNull();
    expect(restoreHtml(`${text}<style data-nx-keep="7"></style>`, blocks)).toBeNull();
  });

  it("leaves a document with nothing to protect untouched", () => {
    expect(protectHtml("<p>Hola</p>")).toEqual({ text: "<p>Hola</p>", blocks: [] });
    expect(restoreHtml("<p>Hello</p>", [])).toBe("<p>Hello</p>");
  });
});

describe("withHtmlLang", () => {
  it("points <html lang> at the target language, and is a no-op without one", () => {
    expect(withHtmlLang('<html lang="es"><body></body></html>', "en")).toBe('<html lang="en"><body></body></html>');
    expect(withHtmlLang("<p>x</p>", "en")).toBe("<p>x</p>");
  });
});
