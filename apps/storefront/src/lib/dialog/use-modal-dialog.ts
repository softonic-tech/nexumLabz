"use client";

import { useEffect, type RefObject } from "react";

/**
 * The storefront's modal-dialog mechanics, in one place: focus in and back
 * out, the Tab trap, Escape, the page behind made `inert` + `aria-hidden`, and
 * the body scroll lock.
 *
 * EXTRACTED FROM `CartDrawer`, unchanged in behaviour, when the certificate
 * viewer became the second dialog that needed them. The storefront has no
 * overlay primitive and may not import the dashboard's (`scope:web` apps share
 * nothing), so this hook IS the primitive. `AgeGate` keeps its own copy on
 * purpose: it is a gate the visitor cannot close, with no opener to return to.
 *
 * The caller renders a portal whose root is `overlayRef` and whose dialog
 * element (`role="dialog"`, `aria-modal`, `tabIndex={-1}`) is `panelRef`, and
 * passes `mounted` — false during the server render, when `createPortal` has
 * no `document`.
 */
export interface ModalDialogOptions {
  readonly open: boolean;
  readonly mounted: boolean;
  /** Called for Escape. The caller wires its own close button and scrim. */
  readonly onClose: () => void;
  readonly overlayRef: RefObject<HTMLElement | null>;
  readonly panelRef: RefObject<HTMLElement | null>;
}

/**
 * Everything a Tab can land on.
 *
 * `[tabindex="-1"]` is excluded by the selector rather than filtered after, so
 * the panel's own programmatic-focus target never becomes a stop in the cycle.
 */
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function focusableWithin(panel: HTMLElement): readonly HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getAttribute("aria-hidden") !== "true",
  );
}

export function useModalDialog({
  open,
  mounted,
  onClose,
  overlayRef,
  panelRef,
}: ModalDialogOptions): void {
  /**
   * Focus in, and focus back out again.
   *
   * The panel itself takes focus rather than the first control: that is what
   * makes a screen reader announce the dialog and its name before its contents.
   * The cleanup runs when `open` flips false OR the dialog unmounts, so a close
   * by any route — Escape, scrim, button, navigation — returns the customer to
   * the control they left. `isConnected` guards the case where that control has
   * since been re-rendered away.
   */
  useEffect(() => {
    if (!open || !mounted) return;
    const previous = document.activeElement;
    const opener = previous instanceof HTMLElement ? previous : null;
    panelRef.current?.focus();
    return () => {
      if (opener !== null && opener.isConnected) opener.focus();
    };
  }, [open, mounted, panelRef]);

  /**
   * Escape, and the tab trap.
   *
   * Listened for on `document` in the CAPTURE phase rather than on the panel:
   * focus can legitimately sit on the panel container itself, and a listener
   * that only sees keys inside the panel cannot bring focus BACK when something
   * outside has taken it.
   */
  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const panel = panelRef.current;
      if (panel === null) return;

      const focusable = focusableWithin(panel);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) {
        // Nothing to cycle through — hold focus on the panel rather than let
        // Tab walk out into a page that is inert to assistive technology.
        event.preventDefault();
        panel.focus();
        return;
      }

      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
        return;
      }
      if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open, onClose, panelRef]);

  /**
   * The page behind, made inert.
   *
   * `aria-modal` alone is a promise, not a mechanism: several screen readers
   * still walk the document underneath. Marking every OTHER child of `<body>`
   * `inert` + `aria-hidden` is what actually removes the page from the virtual
   * cursor and the tab order, and it composes with the trap above rather than
   * replacing it.
   *
   * A child that ALREADY carries either attribute is left alone and not
   * recorded, so closing the dialog cannot un-hide something somebody else hid.
   */
  useEffect(() => {
    if (!open || !mounted) return;
    const overlay = overlayRef.current;
    const body = document.body;
    const hidden: HTMLElement[] = [];

    for (const child of Array.from(body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (overlay !== null && child.contains(overlay)) continue;
      if (child.hasAttribute("aria-hidden") || child.hasAttribute("inert")) continue;
      child.setAttribute("aria-hidden", "true");
      child.setAttribute("inert", "");
      hidden.push(child);
    }

    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    return () => {
      for (const element of hidden) {
        element.removeAttribute("aria-hidden");
        element.removeAttribute("inert");
      }
      body.style.overflow = previousOverflow;
    };
  }, [open, mounted, overlayRef]);
}
