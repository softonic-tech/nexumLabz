/**
 * The age gate's answer, shared by everything that must wait for it.
 *
 * The gate is the first thing a visitor answers, and while it is open it makes
 * the rest of the page inert — so anything else that asks for a click (the
 * cookie banner, the email offer) must not appear until it is accepted: it
 * would sit on top of the gate's own button and its buttons would not work.
 * Waiters check `hasAcceptedAgeGate()` on mount and listen for
 * `AGE_ACCEPTED_EVENT`, which also covers a browser that cannot persist the
 * answer (private mode) and so never reads it back from storage.
 */

/**
 * `_v3` since the November 2026 redesign: the gate is now also where a visitor
 * picks their language, so everyone — including browsers that had passed the
 * old gate — sees it once more.
 */
export const AGE_GATE_STORAGE_KEY = "nexum_age_gate_ok_v3";
export const AGE_ACCEPTED_EVENT = "nexum:age-accepted";

export function hasAcceptedAgeGate(): boolean {
  try {
    return window.localStorage.getItem(AGE_GATE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}
