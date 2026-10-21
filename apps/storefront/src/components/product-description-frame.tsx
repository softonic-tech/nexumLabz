"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { buildDescriptionDocument, parseDescriptionMessage, videoEmbedUrl } from "@nexum/rich-text";

import { useModalDialog } from "@/lib/dialog/use-modal-dialog";

interface ProductDescriptionFrameProps {
  readonly html: string;
  readonly lang: string;
}

/** Before the document reports its height (or if its HTML stops our runtime from running). */
const INITIAL_HEIGHT = 480;

interface Video {
  readonly provider: "youtube" | "vimeo";
  readonly videoId: string;
}

/**
 * A product's full-HTML description, rendered in isolation.
 *
 * `sandbox` WITHOUT `allow-same-origin` is the whole security model: the
 * staff-authored document (styles, video, scripts — anything) runs in an
 * opaque origin with no access to the shop's cookies, storage, page or
 * checkout. `allow-scripts` lets it animate and report its height;
 * `allow-popups` (+ escape) lets its links open in a new tab, normally.
 *
 * Messages are trusted only from THIS frame's window and with THIS frame's id
 * (`parseDescriptionMessage` validates the shape and the video id). A video
 * message opens the real YouTube/Vimeo player here, on the shop's page, in a
 * lightbox — embeds refuse to play inside the sandbox itself.
 */
export function ProductDescriptionFrame({ html, lang }: ProductDescriptionFrameProps) {
  const t = useTranslations("product");
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const frameId = `desc-${useId().replace(/[^a-z0-9]/gi, "").toLowerCase() || "0"}`;
  const srcDoc = useMemo(() => buildDescriptionDocument(html, { frameId, lang }), [html, frameId, lang]);
  const [height, setHeight] = useState(INITIAL_HEIGHT);
  const [video, setVideo] = useState<Video | null>(null);

  useEffect(() => {
    function onMessage(event: MessageEvent): void {
      if (frameRef.current === null || event.source !== frameRef.current.contentWindow) return;
      const message = parseDescriptionMessage(event.data, frameId);
      if (message === null) return;
      if (message.type === "height") setHeight(Math.max(message.height, 40));
      else setVideo({ provider: message.provider, videoId: message.videoId });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frameId]);

  return (
    <>
      <iframe
        ref={frameRef}
        title={t("descriptionFrameTitle")}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        className="mt-4 block w-full border-0"
        style={{ height }}
      />
      {video !== null && <VideoLightbox video={video} onClose={() => setVideo(null)} />}
    </>
  );
}

function VideoLightbox({ video, onClose }: { readonly video: Video; readonly onClose: () => void }) {
  const t = useTranslations("product");
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useModalDialog({ open: true, mounted, onClose, overlayRef, panelRef });

  if (!mounted) return null;

  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-ink/80" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("videoDialogLabel")}
        tabIndex={-1}
        className="relative w-full max-w-4xl outline-none"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t("videoDialogClose")}
          className="absolute -top-11 right-0 border border-white/40 px-3 py-1 text-sm text-white hover:border-white"
        >
          ✕
        </button>
        <div className="aspect-video w-full bg-black">
          <iframe
            title={t("videoDialogLabel")}
            src={videoEmbedUrl(video.provider, video.videoId)}
            className="h-full w-full border-0"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
