"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  buildDescriptionDocument,
  parseDescriptionMessage,
  videoEmbedUrl,
} from "@nexum/rich-text";

/**
 * A product description drawn EXACTLY the way the storefront draws it.
 *
 * Product descriptions are full, unsanitised HTML — styles, backgrounds, video,
 * scripts. The shop renders them inside a sandboxed `srcdoc` iframe built by
 * `buildDescriptionDocument`, so this preview does the same thing with the same
 * function and the same sandbox flags. Anything else would be a preview that
 * disagrees with the shop.
 *
 * THE SANDBOX OMITS `allow-same-origin`, ON PURPOSE. That omission is the
 * security boundary: the document runs in an opaque origin, so a description's
 * script cannot read the dashboard's session cookie, its storage, or the admin
 * page around it. Adding `allow-same-origin` next to `allow-scripts` would let
 * the frame remove its own sandbox — never add it.
 *
 * HEIGHT comes from the frame itself (an opaque document cannot be measured
 * from outside): its runtime posts `{ type: "height" }` messages. A message
 * counts only when it comes from THIS frame's window AND carries this frame's
 * id — `parseDescriptionMessage` proves the shape and the id, the
 * `event.source` check proves the sender.
 *
 * DEBOUNCED. Every new `srcdoc` reloads the frame, so rebuilding on every
 * keystroke would flash and re-run the description's scripts per character.
 * The first render builds immediately; later edits settle for `debounceMs`.
 *
 * A YOUTUBE/VIMEO EMBED becomes a play button inside the frame. The shop opens
 * a lightbox on click; this preview keeps it simple and opens the validated
 * embed URL in a new tab.
 */
export interface DescriptionFramePreviewProps {
  /** The description as the operator typed it. Rendered verbatim, sandboxed. */
  readonly html: string;
  /** The locale the copy is written in; becomes the document's `lang`. */
  readonly lang: string;
  /** Already translated. Names the region and the frame. */
  readonly label: string;
  /** How long typing must pause before the frame reloads. */
  readonly debounceMs?: number;
}

/** The frame's height before (and at least after) the document reports one. */
export const DESCRIPTION_PREVIEW_MIN_HEIGHT = 120;

const DEFAULT_DEBOUNCE_MS = 300;

/**
 * `useId` returns strings like `:r1:` or `«r1»`; `buildDescriptionDocument`
 * accepts only `/^[a-z0-9-]{1,64}$/`. Map one onto the other.
 */
function toFrameId(reactId: string): string {
  const slug = reactId.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `description-preview${slug.startsWith("-") ? "" : "-"}${slug}`.slice(0, 64);
}

export function DescriptionFramePreview({
  html,
  lang,
  label,
  debounceMs = DEFAULT_DEBOUNCE_MS,
}: DescriptionFramePreviewProps) {
  const labelId = useId();
  const frameId = toFrameId(useId());
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // The html the frame currently shows. Seeded with the prop, so the first
  // paint is not delayed by the debounce.
  const [settledHtml, setSettledHtml] = useState(html);
  const [height, setHeight] = useState(DESCRIPTION_PREVIEW_MIN_HEIGHT);

  useEffect(() => {
    if (html === settledHtml) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setSettledHtml(html);
    }, debounceMs);
    return () => {
      clearTimeout(timer);
    };
  }, [html, settledHtml, debounceMs]);

  const srcDoc = useMemo(
    () => buildDescriptionDocument(settledHtml, { frameId, lang }),
    [settledHtml, frameId, lang],
  );

  useEffect(() => {
    function onMessage(event: MessageEvent<unknown>) {
      const frameWindow = frameRef.current?.contentWindow;
      if (frameWindow === null || frameWindow === undefined || event.source !== frameWindow) {
        return;
      }
      const message = parseDescriptionMessage(event.data, frameId);
      if (message === null) {
        return;
      }
      if (message.type === "height") {
        setHeight(Math.max(DESCRIPTION_PREVIEW_MIN_HEIGHT, message.height));
        return;
      }
      window.open(videoEmbedUrl(message.provider, message.videoId), "_blank", "noopener,noreferrer");
    }

    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
    };
  }, [frameId]);

  return (
    <section aria-labelledby={labelId} className="grid gap-[5px]">
      <p
        id={labelId}
        className="m-0 text-[11px] leading-[1.35] font-medium text-[var(--label-secondary)]"
      >
        {label}
      </p>
      <iframe
        ref={frameRef}
        title={label}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        srcDoc={srcDoc}
        className="block w-full border-0"
        style={{ height: `${height}px` }}
      />
    </section>
  );
}
