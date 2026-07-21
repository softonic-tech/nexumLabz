import { cartSchema, wpErrorSchema, type Cart } from "@/lib/types";

const CART_KEY_COOKIE = "nexum_cart_key";
const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;

function wpUrl(): string {
  const url = process.env.NEXT_PUBLIC_WP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_WP_URL is not set");
  return url;
}

export function getStoredCartKey(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|; )nexum_cart_key=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function storeCartKey(key: string): void {
  // Secure on HTTPS so the 30-day cart-session key is never sent over plain HTTP;
  // omitted on http://localhost so dev still works.
  const secure =
    typeof location !== "undefined" && location.protocol === "https:" ? "; secure" : "";
  document.cookie =
    `${CART_KEY_COOKIE}=${encodeURIComponent(key)}; path=/; ` +
    `max-age=${THIRTY_DAYS_SECONDS}; samesite=lax${secure}`;
}

function cartUrl(path: string): string {
  const url = new URL(`/wp-json/cocart/v2/cart${path}`, wpUrl());
  const key = getStoredCartKey();
  if (key) url.searchParams.set("cart_key", key);
  return url.toString();
}

async function handleCartResponse(res: Response): Promise<Cart> {
  const clone = res.clone();
  if (!res.ok) {
    // The error body is untrusted JSON; read it as `unknown` and only surface a
    // message if it actually matches the WP error envelope.
    const raw: unknown = await res.json().catch(() => null);
    const parsed = wpErrorSchema.safeParse(raw);
    throw new Error(
      parsed.success ? parsed.data.message : `Cart request failed (${res.status})`,
    );
  }
  const key = res.headers.get("CoCart-API-Cart-Key");
  if (key) storeCartKey(key);
  // Earn the `Cart` type by parsing CoCart's response rather than casting it.
  const data: unknown = await clone.json();
  return cartSchema.parse(data);
}

export async function addItem(productId: number, quantity = 1): Promise<Cart> {
  const res = await fetch(cartUrl("/add-item"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: String(productId), quantity: String(quantity) }),
  });
  return handleCartResponse(res);
}

export async function getCart(): Promise<Cart> {
  return handleCartResponse(await fetch(cartUrl("")));
}

export async function updateItem(itemKey: string, quantity: number): Promise<Cart> {
  const res = await fetch(cartUrl(`/item/${itemKey}`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity: String(quantity) }),
  });
  return handleCartResponse(res);
}

export async function removeItem(itemKey: string): Promise<Cart> {
  return handleCartResponse(
    await fetch(cartUrl(`/item/${itemKey}`), { method: "DELETE" }),
  );
}

/** Native Woo checkout URL that loads the headless cart (CoCart load-cart). */
export function buildCheckoutUrl(cartKey: string): string {
  return `${wpUrl()}/checkout/?cocart-load-cart=${encodeURIComponent(cartKey)}`;
}
