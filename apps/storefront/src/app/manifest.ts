import type { MetadataRoute } from "next";

/**
 * The web app manifest: what Android Chrome uses for "Add to home screen" and
 * the tab/task-switcher colour. The browser-tab favicon itself comes from the
 * file conventions beside this file (`favicon.ico`, `icon.png`,
 * `apple-icon.png`), generated from the client's icon in
 * `docs/client-feedback-2026-11/assets/05-favicon-source.png`.
 *
 * The colours are the theme's own (`--color-base`, `--color-accent` in
 * globals.css), repeated here because a manifest is JSON, not CSS.
 */
export const MANIFEST_ICONS = [
  { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
] as const;

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nexum Labs",
    short_name: "Nexum Labs",
    start_url: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#2b2fd9",
    icons: [...MANIFEST_ICONS],
  };
}
