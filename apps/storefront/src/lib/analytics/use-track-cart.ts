import { useEffect, useRef } from "react";
import type { Cart } from "@nexum/contracts";

import { cartItems, trackEvent } from "./trackers";

/**
 * Report `view_cart` or `begin_checkout` ONCE per showing of the cart: once
 * per page view of the cart or checkout page, once per opening of the drawer.
 *
 * Waits for a cart with lines — the cart loads after hydration, and an empty
 * basket is not something a shopper viewed. `active` false (the drawer closed)
 * re-arms it for the next showing.
 */
export function useTrackCartOnce(name: "view_cart" | "begin_checkout", active: boolean, cart: Cart | null): void {
  const reported = useRef(false);

  useEffect(() => {
    if (!active) {
      reported.current = false;
      return;
    }
    if (reported.current || cart === null || cart.items.length === 0) return;
    reported.current = true;
    trackEvent({ name, items: cartItems(cart), value: cart.totals.grandTotal, currency: cart.totals.currency });
  }, [name, active, cart]);
}
