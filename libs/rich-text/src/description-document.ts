import sanitizeHtml from "sanitize-html";

/**
 * FULL-HTML PRODUCT DESCRIPTIONS, rendered in isolation.
 *
 * Staff write a product's long description as any HTML they like — layouts,
 * `<style>` blocks, backgrounds, `<video>`, GIFs, animations, even scripts. It
 * is NOT sanitised. Instead it is wrapped by `buildDescriptionDocument` into a
 * complete document that the storefront (and the dashboard preview) render in
 * an `<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox">`
 * via `srcdoc` — deliberately WITHOUT `allow-same-origin`.
 *
 * That omission is the security boundary: the document runs in an opaque
 * origin, so nothing in it can read the shop's cookies or storage, touch the
 * page around it, navigate the shop, or reach checkout. A compromised staff
 * account can therefore not turn a description into an attack on shoppers.
 *
 * Two things a sandbox breaks are handled by the small runtime appended below:
 *  - HEIGHT: the parent cannot measure an opaque document, so the document
 *    reports its own height (`postMessage`) and the frame grows to fit.
 *  - YOUTUBE / VIMEO EMBEDS refuse to play without a real origin. Each such
 *    `<iframe>` is replaced in place by a same-sized thumbnail with a play
 *    button; clicking it asks the parent to open the real player in a lightbox
 *    on the shop's own page, after the parent has validated the video id.
 */

/**
 * THE rule for "is this description HTML or plain text?", asked in one place.
 *
 * The storefront renders a description that matches it inside the sandboxed
 * frame (and plain text as text); the API's translation gateway sends a
 * matching one to DeepL as HTML so only its visible text is translated and
 * billed. Two copies of this regex could disagree, and then a description would
 * be rendered as one kind and translated as the other.
 */
const CONTAINS_MARKUP = /<[a-z!/][^>]*>/i;

export function descriptionIsHtml(description: string): boolean {
  return CONTAINS_MARKUP.test(description);
}

export const DESCRIPTION_MESSAGE_SOURCE = "nexum-description";

/** A message the description document sends to the page framing it. */
export type DescriptionMessage =
  | { readonly source: typeof DESCRIPTION_MESSAGE_SOURCE; readonly frameId: string; readonly type: "height"; readonly height: number }
  | {
      readonly source: typeof DESCRIPTION_MESSAGE_SOURCE;
      readonly frameId: string;
      readonly type: "video";
      readonly provider: "youtube" | "vimeo";
      readonly videoId: string;
    };

const FRAME_ID = /^[a-z0-9-]{1,64}$/;
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{1,12}$/;

/**
 * Parse a message from a description frame. The CALLER must also check that
 * `event.source` is that frame's window — this only proves the shape.
 */
export function parseDescriptionMessage(data: unknown, frameId: string): DescriptionMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  if (record["source"] !== DESCRIPTION_MESSAGE_SOURCE || record["frameId"] !== frameId) return null;
  if (record["type"] === "height") {
    const height = record["height"];
    return typeof height === "number" && Number.isFinite(height) && height >= 0 && height <= 200_000
      ? { source: DESCRIPTION_MESSAGE_SOURCE, frameId, type: "height", height: Math.ceil(height) }
      : null;
  }
  if (record["type"] === "video") {
    const provider = record["provider"];
    const videoId = record["videoId"];
    if (provider === "youtube" && typeof videoId === "string" && YOUTUBE_ID.test(videoId)) {
      return { source: DESCRIPTION_MESSAGE_SOURCE, frameId, type: "video", provider, videoId };
    }
    if (provider === "vimeo" && typeof videoId === "string" && VIMEO_ID.test(videoId)) {
      return { source: DESCRIPTION_MESSAGE_SOURCE, frameId, type: "video", provider, videoId };
    }
  }
  return null;
}

/** The embed URL the PARENT opens for a validated video message. */
export function videoEmbedUrl(provider: "youtube" | "vimeo", videoId: string): string {
  return provider === "youtube"
    ? `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0`
    : `https://player.vimeo.com/video/${videoId}?autoplay=1`;
}

/**
 * Plain text of a description, for search engines and screen readers that do
 * not enter the frame. Every tag removed; `<style>`/`<script>` content dropped.
 */
export function descriptionPlainText(html: string): string {
  // A space after every block boundary, or "<h2>A</h2><p>B</p>" reads "AB".
  const spaced = html.replace(/<\/(?:p|div|h[1-6]|li|tr|td|th|section|article|header|footer|blockquote|figcaption)\s*>|<br\s*\/?>/gi, "$& ");
  return sanitizeHtml(spaced, { allowedTags: [], allowedAttributes: {}, nonTextTags: ["style", "script", "textarea", "noscript", "template"] })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Neutral defaults so a description with no styling of its own still reads
 * like the shop (system font, the shop's ink colour, media never overflowing).
 * Hex values live here, not as the shop's CSS variables, because an isolated
 * document cannot see the page's stylesheet. Staff CSS overrides all of it.
 */
const BASE_CSS = [
  "html,body{margin:0;padding:0;background:transparent}",
  "body{font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#565b67;line-height:1.65;font-size:16px;overflow-wrap:break-word}",
  "h1,h2,h3,h4{color:#0d0f15;line-height:1.2}",
  "a{color:#2326c0}",
  "img,video,svg,canvas{max-width:100%;height:auto}",
  "iframe{max-width:100%}",
  ".nexum-video{position:relative;display:block;max-width:100%;aspect-ratio:16/9;background:#0d0f15 center/cover no-repeat;border:0;border-radius:12px;cursor:pointer;overflow:hidden;padding:0}",
  ".nexum-video::after{content:'';position:absolute;inset:50% auto auto 50%;width:68px;height:48px;margin:-24px 0 0 -34px;border-radius:12px;background:rgba(13,15,21,.82) url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='white' d='M8 5v14l11-7z'/></svg>\") center/28px no-repeat}",
].join("");

/**
 * The runtime appended after the staff HTML. Self-contained and dependency-
 * free; `frameId` is interpolated only after passing `FRAME_ID`.
 */
function runtime(frameId: string): string {
  return `(function(){
var SRC=${JSON.stringify(DESCRIPTION_MESSAGE_SOURCE)},ID=${JSON.stringify(frameId)};
function send(m){m.source=SRC;m.frameId=ID;try{parent.postMessage(m,"*")}catch(e){}}
function videoOf(src){var m;
if((m=/(?:youtube(?:-nocookie)?\\.com\\/(?:embed|shorts)\\/|youtu\\.be\\/)([A-Za-z0-9_-]{11})/.exec(src)))return{provider:"youtube",videoId:m[1]};
if((m=/player\\.vimeo\\.com\\/video\\/(\\d{1,12})/.exec(src)))return{provider:"vimeo",videoId:m[1]};
return null}
var frames=document.querySelectorAll("iframe");
for(var i=0;i<frames.length;i++){var f=frames[i],v=videoOf(f.getAttribute("src")||"");if(!v)continue;
var b=document.createElement("button");b.type="button";b.className="nexum-video";b.setAttribute("aria-label","Play video");
var w=f.getAttribute("width"),h=f.getAttribute("height");b.style.width=w?(/^\\d+$/.test(w)?w+"px":w):"100%";
if(h&&w&&/^\\d+$/.test(h)&&/^\\d+$/.test(w))b.style.aspectRatio=w+"/"+h;
if(v.provider==="youtube")b.style.backgroundImage="url(https://i.ytimg.com/vi/"+v.videoId+"/hqdefault.jpg)";
(function(v){b.addEventListener("click",function(){send({type:"video",provider:v.provider,videoId:v.videoId})})})(v);
f.parentNode.replaceChild(b,f)}
var last=-1;function report(){var h=Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0);if(h!==last){last=h;send({type:"height",height:h})}}
report();window.addEventListener("load",report);
if(window.ResizeObserver){new ResizeObserver(report).observe(document.documentElement)}else{setInterval(report,500)}
document.addEventListener("load",report,true);
})();`;
}

/**
 * The complete `srcdoc` for a description. `frameId` ties the frame's messages
 * to the frame that sent them; it must match `FRAME_ID`.
 */
export function buildDescriptionDocument(html: string, options: { readonly frameId: string; readonly lang: string }): string {
  if (!FRAME_ID.test(options.frameId)) throw new RangeError("frameId must match /^[a-z0-9-]{1,64}$/");
  const lang = /^[a-z]{2}$/.test(options.lang) ? options.lang : "es";
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>${BASE_CSS}</style></head><body>${html}<script>${runtime(options.frameId)}</script></body></html>`;
}
