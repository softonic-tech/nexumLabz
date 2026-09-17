import type { PublicPackComponent, PublicProduct } from "@nexum/contracts";
import { fetchProductPackComponents } from "@/lib/api";

/**
 * The products ONE pack is made of, resolved for the PDP's read-only "this pack
 * includes…" panel.
 *
 * NO PURCHASABILITY FILTER, unlike `fetchAddOns`. An add-on is an optional
 * upsell — one that has gone out of stock simply should not be offered. A pack
 * component is the opposite: it is part of what the pack IS, so a shopper must
 * see all of it, including a component that currently cannot be added. Whether
 * the pack can actually be bought right now is a fact the "add pack to cart"
 * button surfaces on its own attempt (`CartService.addPack`'s per-component
 * stock check), not something this list pre-empts by hiding a row.
 *
 * DEGRADES TO AN EMPTY LIST ON FAILURE, same reasoning `fetchAddOns` gives: an
 * API blip resolving the pack's contents must not take the whole product page
 * down with it.
 *
 * NO REQUEST AT ALL for a non-PACK product — `packComponents` is empty for
 * every one of them, so the common case costs nothing.
 */
export async function fetchPackComponents(
  product: PublicProduct,
): Promise<readonly PublicPackComponent[]> {
  if (product.packComponents.length === 0) {
    return [];
  }

  try {
    return await fetchProductPackComponents(product.slug);
  } catch {
    return [];
  }
}
