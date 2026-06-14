"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import * as cocart from "@/lib/wp/cocart";
import type { Cart } from "@/lib/types";

interface CartContextValue {
  cart: Cart | null;
  itemCount: number;
  add: (productId: number, quantity?: number) => Promise<void>;
  update: (itemKey: string, quantity: number) => Promise<void>;
  remove: (itemKey: string) => Promise<void>;
  refresh: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);

  const refresh = useCallback(async () => {
    if (!cocart.getStoredCartKey()) return;
    try {
      setCart(await cocart.getCart());
    } catch {
      // Keep the last known cart on transient failures.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const add = useCallback(async (productId: number, quantity = 1) => {
    setCart(await cocart.addItem(productId, quantity));
  }, []);

  const update = useCallback(async (itemKey: string, quantity: number) => {
    setCart(await cocart.updateItem(itemKey, quantity));
  }, []);

  const remove = useCallback(async (itemKey: string) => {
    setCart(await cocart.removeItem(itemKey));
  }, []);

  return (
    <CartContext.Provider
      value={{ cart, itemCount: cart?.item_count ?? 0, add, update, remove, refresh }}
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
