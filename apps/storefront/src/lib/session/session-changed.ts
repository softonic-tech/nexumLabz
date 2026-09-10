/**
 * The signal that the signed-in identity has changed.
 *
 * WHY AN EVENT AND NOT `router.refresh()`. The header resolves the viewer on the
 * client, because the catalogue is served from a shared ISR cache and anything
 * per-visitor rendered on the server is baked into HTML everyone receives. That
 * makes the header's own state authoritative — and `router.refresh()` re-renders
 * SERVER components only. It cannot reset client state, and the header lives in
 * the layout, which survives client-side navigation. So after signing in, the
 * header would keep saying "Sign in" until a full page load: the reported bug,
 * moved one step later.
 *
 * A hard `location.assign` would also work and was rejected: it throws away the
 * SPA transition on the two flows where the app should feel most responsive, and
 * on sign-in it means rebuilding the locale-correct URL by hand — the exact
 * duplication `@/i18n/navigation` exists to prevent.
 *
 * This is deliberately a DOM event rather than a context: the publishers
 * (`SignInForm`, `AccountControl`) and the subscriber (`Header`) sit in
 * different branches of the tree, and threading a provider between them would be
 * a lot of wiring for one boolean's worth of news.
 */

/** Namespaced so it cannot collide with a library's own event. */
export const SESSION_CHANGED_EVENT = "nexum:session-changed";

/**
 * Announce that the session was created or destroyed.
 *
 * SAFE TO CALL FROM ANYWHERE, including a server render, where it is a no-op —
 * a caller should not have to guard it, because a caller that forgets the guard
 * gets a crash rather than a stale header.
 */
export function notifySessionChanged(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
}
