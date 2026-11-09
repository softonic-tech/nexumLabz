"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { PublicProductVariant } from "@nexum/contracts";
import { isPurchasable } from "@/lib/catalog/view";

/**
 * WHICH VARIANT the product detail page is currently speaking about.
 *
 * WHY A PROVIDER AT ALL. Choosing a variant is state, so it has to live on the
 * client — but TWO slices in different grid columns follow from that choice: the
 * hero image on the left and the price / stock line / buy button on the right,
 * with server-rendered markup (the heading, the copy) sitting between them. A
 * value shared by two siblings that are not each other's parent is what context
 * is for.
 *
 * THE ALTERNATIVES WERE WORSE.
 *  - Making the page a client component would drag the whole subtree across the
 *    boundary with it, `ProductJsonLd` included — and that one is a SERVER
 *    component on purpose, because structured data injected after hydration is
 *    read inconsistently by crawlers and not at all by those that never run JS.
 *  - Carrying the selection in the URL (`?variant=…`) would let the page render
 *    the hero on the server, but reading `searchParams` opts the route out of
 *    static generation: `generateStaticParams` and the 60-second ISR window
 *    would both be forfeited, and every click on a size would round-trip, for
 *    state that has no reason to survive a reload.
 *
 * So the state is lifted into the SMALLEST client component that can contain
 * both consumers, and the page stays a server component that fetches once and
 * passes plain props in. `CartProvider` is still the app-wide provider wired in
 * the layout; this one is page-scoped and mounted by the detail page alone.
 */
export interface SelectedVariantContextValue {
  /** Active variants in display order — see `purchasableVariants`. */
  readonly variants: readonly PublicProductVariant[];
  /** `undefined` only for an empty list, which `variants.min(1)` forbids. */
  readonly selected: PublicProductVariant | undefined;
  readonly select: (variantId: string) => void;
  /**
   * Whether the SHOPPER actually picked `selected`, as opposed to it being a
   * price/stock preview nobody has chosen yet. A multi-variant product starts
   * with nothing chosen — `selected` still names a real, purchasable row so the
   * price and stock line have something honest to show on first paint, but a
   * consumer that gates buying on a real choice (`ProductPurchasePanel`) reads
   * THIS, not `selected`, to decide whether one has actually been made.
   * Always `true` for a single-variant product: there is no real choice to make,
   * so nothing is left pending.
   */
  readonly hasChosen: boolean;
}

const SelectedVariantContext = createContext<SelectedVariantContextValue | null>(null);

interface SelectedVariantProviderProps {
  readonly variants: readonly PublicProductVariant[];
  /**
   * A dosage page's variant (`/products/x/10-mg`). It starts CHOSEN: the address
   * names the dose, which is as explicit a choice as touching the picker.
   */
  readonly initialVariantId?: string | undefined;
  readonly children: ReactNode;
}

export function SelectedVariantProvider({
  variants,
  initialVariantId,
  children,
}: SelectedVariantProviderProps) {
  // `null` means "nothing chosen yet". A single-variant product has no real
  // choice to make, so it starts pre-chosen; a product with more than one
  // variant starts UNCHOSEN on purpose — landing on the page and clicking "Añadir
  // al carrito" without ever touching the picker used to silently buy whichever
  // SKU sorted first purchasable, which is exactly the "obligatorio de
  // seleccionar" bug this field exists to close.
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialVariantId ?? (variants.length === 1 ? (variants.at(0)?.id ?? null) : null),
  );

  const select = useCallback((variantId: string) => {
    setSelectedId(variantId);
  }, []);

  const value = useMemo<SelectedVariantContextValue>(() => {
    const matched = selectedId === null ? undefined : variants.find((variant) => variant.id === selectedId);
    return {
      variants,
      // Falls back to the first variant a shopper could actually buy — a
      // PREVIEW for the price/stock line, not a claim that the shopper chose
      // it (see `hasChosen`). The same fallback also covers a stale id: a
      // revalidation that swapped the catalog under a mounted page must still
      // render a sellable variant, not an empty column.
      selected: matched ?? variants.find(isPurchasable) ?? variants.at(0),
      select,
      hasChosen: selectedId !== null,
    };
  }, [variants, selectedId, select]);

  return (
    <SelectedVariantContext.Provider value={value}>{children}</SelectedVariantContext.Provider>
  );
}

/**
 * The current selection. Throws outside the provider, exactly as `useCart` does:
 * a consumer that silently rendered a default would be a hero image and a buy
 * button quietly disagreeing about which SKU is on screen.
 */
export function useSelectedVariant(): SelectedVariantContextValue {
  const value = useContext(SelectedVariantContext);
  if (value === null) {
    throw new Error("useSelectedVariant must be used inside a SelectedVariantProvider");
  }
  return value;
}
