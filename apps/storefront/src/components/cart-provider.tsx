"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocale } from "next-intl";
import type { Cart } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import {
  addCartItem,
  addPackToCart,
  applyDiscountCode,
  clearStoredCartToken,
  discountCodeSchema,
  fetchCart,
  readStoredCartToken,
  removeCartItem,
  removeDiscountCode,
  removePack,
  updateCartItemQuantity,
} from "@/lib/api";
import { clearReferralDiscountCookie, readReferralDiscountCode } from "@/lib/referral/referral-cookie";
import { cartLineItem, trackCartChange } from "@/lib/analytics/trackers";

/**
 * The cart, held once for the whole app.
 *
 * It speaks to the platform cart API through `@/lib/api`. Four properties of
 * that model are load-bearing for everything below:
 *
 *  1. THE SELLABLE UNIT IS THE VARIANT. `add` takes a variant UUID, not a
 *     numeric product id — a product with two sizes has no single price, so
 *     there is nothing sensible for a product-level "add" to charge.
 *  2. THE RESPONSE IS THE STATE. Every mutation returns the WHOLE cart with
 *     server-computed totals, so nothing here merges a partial update or
 *     recomputes a number. `setCart` takes what the API said, or the state does
 *     not move at all.
 *  3. THE SESSION IS AN OPAQUE HEADER TOKEN, not a query parameter. The client
 *     owns reading, sending and persisting it; this file only has to know
 *     whether one EXISTS, for the reason in `refresh` below.
 *  4. LINE NAMES ARE LOCALE-DEPENDENT. The cart API returns display names in the
 *     requested language, so the active locale is part of every call and a
 *     locale switch re-reads the cart rather than leaving a Spanish basket on an
 *     English page.
 *
 * The `useCart` contract is otherwise preserved on purpose — same names, same
 * throw-outside-the-provider behaviour — so the header badge keeps rendering
 * `itemCount` with no knowledge of any of the above.
 */
export interface CartContextValue {
  readonly cart: Cart | null;
  readonly itemCount: number;
  /** `variantId` is a UUID: the variant is what has a price and a stock level. */
  readonly add: (variantId: string, quantity?: number) => Promise<void>;
  readonly update: (itemId: string, quantity: number) => Promise<void>;
  readonly remove: (itemId: string) => Promise<void>;
  /**
   * Add a whole pack. `packProductId` is a PRODUCT id, not a variant — the
   * pack's own variant is never added to the cart, only its resolved
   * components. Deliberately NOT caught, for the same reason `add` is not: the
   * add-pack button is where a shopper is waiting on a specific answer.
   */
  readonly addPack: (packProductId: string, quantity?: number) => Promise<void>;
  /** Remove every line of one pack instance atomically. Same failure handling as `remove`. */
  readonly removePack: (packInstanceId: string) => Promise<void>;
  /**
   * Attach a discount code to the cart, or REJECT with the reason it was
   * refused.
   *
   * Unlike `update` and `remove` this deliberately does NOT swallow its
   * failure. Those two can resync silently because the shopper can see the
   * answer — the line is still there, the quantity did not move. A refused
   * coupon has no visible consequence at all: the totals are identical whether
   * the code expired, the basket is below the minimum or the network dropped,
   * and only one of those is worth trying again. The coupon panel is the single
   * surface that can say which, so the error has to reach it.
   */
  readonly applyDiscount: (codes: string | readonly string[]) => Promise<void>;
  /** Detach the current code. Rejects for the same reason `applyDiscount` does. */
  readonly removeDiscount: () => Promise<void>;
  readonly refresh: () => Promise<void>;
  /**
   * Forget this browser's cart entirely: drop the stored token and empty local
   * state.
   *
   * CALLED WHEN AN ORDER IS CONFIRMED PAID, and nowhere else. Checkout CONVERTS
   * a cart into an order server-side, so the token in the cookie afterwards
   * points at a cart that can never be added to again. Leaving it there means
   * the next `GET /v1/cart` answers for a converted cart and the header badge
   * keeps showing items the customer already bought — the classic "my basket
   * still has my last order in it" bug.
   *
   * NOT called at redirect time. A customer who abandons the hosted payment page
   * and comes back must still have their basket.
   */
  readonly reset: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

/**
 * The API's hard ceiling per line (`addCartItemSchema`/`updateCartItemSchema`).
 * Exported so a quantity control can stop AT the limit rather than discover it
 * as a 400 the shopper experiences as a dead button.
 */
export const MAX_LINE_QUANTITY = 99;

/**
 * The API's hard ceiling on "how many of this whole pack" (`addPackToCartSchema`).
 * Lower than `MAX_LINE_QUANTITY`: a pack already multiplies 2-6 real lines, so
 * ten packs is up to 60 lines written in one call.
 */
export const MAX_PACK_QUANTITY = 10;

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  // The cart as it was BEFORE a mutation, for the analytics events that need
  // the line that is about to change or disappear. The callbacks below are
  // memoised on the locale alone, so they read it here rather than closing
  // over a stale `cart`.
  const cartRef = useRef<Cart | null>(null);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  // `useLocale` is typed `string` because next-intl cannot know our vocabulary.
  // Narrow it rather than assert it: an unexpected segment falls back to the
  // default locale instead of reaching the API as an unparseable query value.
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;

  const refresh = useCallback(async () => {
    // The guard is load-bearing, not an optimisation. `GET /v1/cart` CREATES a
    // cart when the caller has none, so an unconditional read on mount would
    // mint a row and a token for every visitor and every crawler that ever
    // loaded a page. No stored token means no cart has ever existed for this
    // browser, and the correct local state for that is `null`.
    if (readStoredCartToken() === null) return;
    try {
      const { cart: next } = await fetchCart({ locale });
      setCart(next);
    } catch {
      // Keep the last known cart on transient failures — an empty basket shown
      // to someone who has one is worse than a slightly stale one.
    }
  }, [locale]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /**
   * Quiet, best-effort auto-apply of a vanity-link referral code.
   *
   * `[partnerSlug]/route.ts` sets `nexum_ref_discount` on a click; this is
   * the OTHER half of that promise — applying it when this browser's cart
   * still has a coupon slot. NOT the same path as `applyDiscount`
   * above: a failure here (expired, since-deleted code) is swallowed rather
   * than surfaced, because the visit was already counted and this is a
   * bonus, not a promise made twice. `attempted` is a same-mount guard
   * against a double-fire race; the cookie itself is what actually stops a
   * SECOND attempt across page loads — see `clearReferralDiscountCookie`'s
   * own doc comment for why it is cleared after this ONE attempt regardless
   * of outcome.
   */
  const referralAttempted = useRef(false);

  useEffect(() => {
    if (cart === null || cart.discountCodes.length >= 2 || referralAttempted.current) {
      return;
    }

    const referralCode = readReferralDiscountCode();
    if (referralCode === null) {
      return;
    }

    referralAttempted.current = true;

    const parsed = discountCodeSchema.safeParse(referralCode);
    if (!parsed.success) {
      clearReferralDiscountCookie();
      return;
    }

    if (cart.discountCodes.includes(parsed.data)) {
      clearReferralDiscountCookie();
      return;
    }

    applyDiscountCode([...cart.discountCodes, parsed.data], { locale })
      .then(({ cart: next }) => {
        setCart(next);
      })
      .catch(() => {
        // Silent — see this effect's own doc comment.
      })
      .finally(() => {
        clearReferralDiscountCookie();
      });
  }, [cart, locale]);

  const add = useCallback(
    async (variantId: string, quantity = 1) => {
      // Deliberately NOT caught: the add button is the one place a shopper is
      // waiting on a specific answer ("is this in stock?"), so the failure has
      // to reach the component that can say so.
      const { cart: next } = await addCartItem({ variantId, quantity }, { locale });
      setCart(next);
      const line = next.items.find((item) => item.variantId === variantId && item.packInstanceId === null);
      if (line !== undefined) trackCartChange("add_to_cart", [cartLineItem(line, quantity)], next.totals.currency);
    },
    [locale],
  );

  const update = useCallback(
    async (itemId: string, quantity: number) => {
      try {
        const before = cartRef.current?.items.find((item) => item.id === itemId);
        const { cart: next } = await updateCartItemQuantity(itemId, quantity, { locale });
        setCart(next);
        if (before !== undefined && quantity !== before.quantity) {
          // A tier price may have moved with the quantity: the line as it is NOW.
          const after = next.items.find((item) => item.id === itemId) ?? before;
          const delta = quantity - before.quantity;
          trackCartChange(
            delta > 0 ? "add_to_cart" : "remove_from_cart",
            [cartLineItem(after, Math.abs(delta))],
            next.totals.currency,
          );
        }
      } catch {
        // Re-read rather than guess: a rejected quantity change means our idea
        // of the cart and the server's have diverged.
        void refresh();
      }
    },
    [locale, refresh],
  );

  const remove = useCallback(
    async (itemId: string) => {
      try {
        const before = cartRef.current?.items.find((item) => item.id === itemId);
        const { cart: next } = await removeCartItem(itemId, { locale });
        setCart(next);
        if (before !== undefined) trackCartChange("remove_from_cart", [cartLineItem(before)], next.totals.currency);
      } catch {
        void refresh();
      }
    },
    [locale, refresh],
  );

  const addPack = useCallback(
    async (packProductId: string, quantity = 1) => {
      const { cart: next } = await addPackToCart({ packProductId, quantity }, { locale });
      setCart(next);
      // A pack is reported as its component lines — what the cart and the
      // order hold. Every instance of the same pack is the same lines, so one
      // instance's lines times the number of packs added.
      const lines = next.items.filter((item) => item.packProductId === packProductId);
      const instance = lines[0]?.packInstanceId;
      if (instance !== undefined && instance !== null) {
        trackCartChange(
          "add_to_cart",
          lines.filter((item) => item.packInstanceId === instance).map((item) => cartLineItem(item, item.quantity * quantity)),
          next.totals.currency,
        );
      }
    },
    [locale],
  );

  const removePackInstance = useCallback(
    async (packInstanceId: string) => {
      try {
        const before = cartRef.current?.items.filter((item) => item.packInstanceId === packInstanceId) ?? [];
        const { cart: next } = await removePack(packInstanceId, { locale });
        setCart(next);
        trackCartChange("remove_from_cart", before.map((item) => cartLineItem(item)), next.totals.currency);
      } catch {
        void refresh();
      }
    },
    [locale, refresh],
  );

  const applyDiscount = useCallback(
    async (codes: string | readonly string[]) => {
      // NOT caught — see `CartContextValue.applyDiscount`. A swallowed refusal
      // here is a coupon field that does nothing and explains nothing.
      const { cart: next } = await applyDiscountCode(codes, { locale });
      setCart(next);
    },
    [locale],
  );

  const removeDiscount = useCallback(async () => {
    const { cart: next } = await removeDiscountCode({ locale });
    setCart(next);
  }, [locale]);

  const reset = useCallback(() => {
    clearStoredCartToken();
    setCart(null);
  }, []);

  return (
    <CartContext.Provider
      value={{
        cart,
        itemCount: cart?.itemCount ?? 0,
        add,
        update,
        remove,
        addPack,
        removePack: removePackInstance,
        applyDiscount,
        removeDiscount,
        refresh,
        reset,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
