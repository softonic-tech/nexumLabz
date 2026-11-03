import { describe, expect, it } from "vitest";

import {
  buildDescriptionDocument,
  descriptionIsHtml,
  descriptionPlainText,
  parseDescriptionMessage,
  videoEmbedUrl,
} from "./description-document";

describe("buildDescriptionDocument", () => {
  it("keeps the staff HTML verbatim — styles, video, scripts — inside a complete document", () => {
    const html = '<style>.hero{background:url(x.gif)}</style><div class="hero"><video src="a.mp4" autoplay></video></div><script>window.x=1</script>';
    const doc = buildDescriptionDocument(html, { frameId: "desc-1", lang: "fr" });

    expect(doc.startsWith("<!doctype html><html lang=\"fr\">")).toBe(true);
    expect(doc).toContain(html);
    expect(doc).toContain('<base target="_blank">');
    expect(doc).toContain('"desc-1"');
  });

  it("refuses a frame id that could break out of the runtime script", () => {
    expect(() => buildDescriptionDocument("x", { frameId: '"];alert(1)//', lang: "es" })).toThrow(RangeError);
  });
});

describe("parseDescriptionMessage", () => {
  const base = { source: "nexum-description", frameId: "desc-1" };

  it("accepts a height and a validated video from the matching frame", () => {
    expect(parseDescriptionMessage({ ...base, type: "height", height: 812.4 }, "desc-1")).toMatchObject({ type: "height", height: 813 });
    expect(parseDescriptionMessage({ ...base, type: "video", provider: "youtube", videoId: "dQw4w9WgXcQ" }, "desc-1")).toMatchObject({ videoId: "dQw4w9WgXcQ" });
    expect(parseDescriptionMessage({ ...base, type: "video", provider: "vimeo", videoId: "76979871" }, "desc-1")).toMatchObject({ provider: "vimeo" });
  });

  it("rejects another frame's messages, foreign shapes and unsafe video ids", () => {
    expect(parseDescriptionMessage({ ...base, type: "height", height: 10 }, "desc-2")).toBeNull();
    expect(parseDescriptionMessage({ ...base, type: "height", height: "10" }, "desc-1")).toBeNull();
    expect(parseDescriptionMessage({ ...base, type: "video", provider: "youtube", videoId: "x\"><script>" }, "desc-1")).toBeNull();
    expect(parseDescriptionMessage({ ...base, type: "video", provider: "evil", videoId: "1" }, "desc-1")).toBeNull();
    expect(parseDescriptionMessage("hi", "desc-1")).toBeNull();
  });
});

describe("videoEmbedUrl / descriptionPlainText", () => {
  it("builds the lightbox URL for each provider", () => {
    expect(videoEmbedUrl("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0");
    expect(videoEmbedUrl("vimeo", "76979871")).toBe("https://player.vimeo.com/video/76979871?autoplay=1");
  });

  it("reduces a description to readable text, without CSS or script contents", () => {
    expect(descriptionPlainText("<style>p{color:red}</style><h2>BPC&nbsp;157</h2><p>Pureza &gt; 99%</p><script>x()</script>")).toBe("BPC 157 Pureza > 99%");
  });
});

describe("descriptionIsHtml", () => {
  it("calls markup HTML and prose plain text", () => {
    expect(descriptionIsHtml("<!DOCTYPE html><html></html>")).toBe(true);
    expect(descriptionIsHtml("<p>Pure</p>")).toBe(true);
    expect(descriptionIsHtml("Each batch is tested by HPLC.")).toBe(false);
    // A comparison in prose is not a tag.
    expect(descriptionIsHtml("Purity < 99 % is rejected")).toBe(false);
  });
});
