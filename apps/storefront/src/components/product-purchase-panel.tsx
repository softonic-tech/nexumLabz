"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import {
  resolveUnitPrice,
  STACK_DISCOUNT_BEST_PRICE_QUANTITY,
  type Locale,
  type Promotion,
  type PublicProduct,
  type PublicProductVariant,
} from "@nexum/contracts";
import { formatMoney, multiply } from "@nexum/money";
import { MAX_LINE_QUANTITY, useCart } from "@/components/cart-provider";
import { defaultSelectedQuantity, PriceTierPicker } from "@/components/price-tier-picker";
import { PromoProductNotice } from "@/components/promo";
import {
  addOnQuantity,
  defaultAddOnSelection,
  ProductAddOnsField,
  type AddOnSelection,
} from "@/components/product-add-ons-field";
import { useSelectedVariant } from "@/components/selected-variant";
import { trackProductView } from "@/lib/analytics/trackers";
import { useRouter } from "@/i18n/navigation";
import { productName } from "@/lib/catalog/view";
import { addToCartMessageKey } from "@/lib/cart/add-error";
import { isPurchasable, variantLabel, variantMedia } from "@/lib/catalog/view";

/**
 * THE BUY COLUMN: everything between "which one" and "it is in the basket".
 *
 * IT IS ONE DECISION, SO IT IS ONE BUTTON. The column runs stock → size →
 * price → volume table → add-ons → quantity → add, which is the order the
 * shopper actually asks the questions in. Add-ons used to sit in a strip below
 * the description with a button each, which made buying a peptide and the water
 * it needs two separate purchases — the second one after scrolling past
 * everything, which is where attention has already gone.
 *
 * A SINGLE-VARIANT PRODUCT SHOWS NO PICKER. `variant.name` is `null` in the
 * contract precisely to say "there is nothing to choose between here", and
 * rendering one button labelled with the product's own name is worse than none.
 *
 * THE SELECTION ITSELF IS NOT HELD HERE. It lives in `SelectedVariantProvider`
 * because the page's server-rendered markup sits between the consumers; this
 * panel OWNS the interaction and READS the state.
 *
 * THE PRICE SHOWN IS THE PRICE CHARGED. The headline follows `resolveUnitPrice`
 * from `@nexum/contracts` — the same function the cart charges through — so
 * raising the quantity past a tier threshold moves the quoted figure and the
 * charged figure together, by construction rather than by agreement.
 */
interface ProductPurchasePanelProps {
  locale: Locale;
  /**
   * The whole product, for the option thumbnails. `variantMedia` already owns
   * the rule "this variant's image, or the product's" and is tested for it.
   */
  product: PublicProduct;
  /**
   * The add-ons this page offers, already filtered and capped by `fetchAddOns`.
   * Empty for the overwhelming majority of products, which then render no
   * add-on section at all.
   */
  addOns?: readonly PublicProduct[];
  /** The promotion running now; its notice sits under the price. */
  promotion?: Promotion | null;
}

type Status = "idle" | "adding" | "added" | "error";

/** Below this many units we say so; above it we say nothing rather than a number. */
const LOW_STOCK_THRESHOLD = 5;

export function ProductPurchasePanel({
  locale,
  product,
  addOns = [],
  promotion = null,
}: ProductPurchasePanelProps) {
  const t = useTranslations("product");
  const { variants, selected, select, hasChosen } = useSelectedVariant();

  // view_item — once per product page, priced at the product's lead variant
  // (what the page leads with), not at a later pick.
  useEffect(() => {
    trackProductView(product, locale);
  }, [product, locale]);
  const { add } = useCart();
  const router = useRouter();

  // DEFAULTS TO THE BEST-VALUE TIER, not to 1. A shopper who never touches the
  // quantity control still lands on the deepest discount the variant offers —
  // the "stock up and save" tiles below are there to be pre-selected, not just
  // clickable. `selected` can still be `undefined` here (the guard below is
  // the next line after every hook), so the lazy initialiser falls back to no
  // tiers at all rather than reading a property off `undefined`.
  const [quantity, setQuantity] = useState(() =>
    defaultSelectedQuantity(selected?.priceTiers ?? [], product.stackDiscountEnabled),
  );
  // PRE-SELECTED FROM THE HOST'S OWN EDGES. An operator may nominate a variant
  // per add-on — "3 ml of water, free, with this peptide" — and it arrives
  // ticked rather than waiting to be found. A lazy initialiser, so the list is
  // computed once: these are server props and do not change under the panel.
  //
  // `defaultAddOnSelection` drops a default whose variant cannot currently be
  // bought, which is why this cannot be a plain map over the refs.
  const [addOnSelection, setAddOnSelection] = useState<readonly AddOnSelection[]>(() =>
    defaultAddOnSelection(product, addOns),
  );
  const [status, setStatus] = useState<Status>("idle");
  const [errorKey, setErrorKey] = useState<string | null>(null);

  // THE STICKY BAR (client request, 2026-11-03: "el sticky add to cart que se
  // queda fijo en la página de producto"). It shows only while the real buy
  // row is OFF screen, so the two are never on view together, and it lives in
  // this component so it acts on the SAME selection, quantity and add-ons —
  // a second copy of that state is how the two buttons would start to differ.
  // Phones only, by CSS. No IntersectionObserver (old browsers, jsdom) means
  // no bar: the page is then exactly what it was before.
  const buyRowRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLFieldSetElement | null>(null);
  const [stickyVisible, setStickyVisible] = useState(false);
  useEffect(() => {
    const row = buyRowRef.current;
    if (row === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) setStickyVisible(!entry.isIntersecting);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  // Room at the foot of the page, so the bar never covers the footer's last lines.
  useEffect(() => {
    document.body.classList.toggle("has-sticky-buy", stickyVisible);
    return () => document.body.classList.remove("has-sticky-buy");
  }, [stickyVisible]);

  if (selected === undefined) return null;

  // A picker is worth rendering only when at least one variant is actually
  // labelled; unlabelled multi-variant data would otherwise produce buttons
  // captioned with raw SKUs.
  const labels = variants.map((variant) => variantLabel(variant, locale));
  const showPicker = variants.length > 1 && labels.some((label) => label !== null);

  // MANDATORY SELECTION, but only where there is something to select: a picker
  // with no visible options (unlabelled multi-variant data) has no way for a
  // shopper to ever set `hasChosen`, so gating on it there would be a dead end
  // rather than a requirement.
  const buyable = isPurchasable(selected) && (!showPicker || hasChosen);
  const stock = stockLabelKey(selected);
  const currency = selected.price.currency;

  // THE TIER-AWARE UNIT PRICE, from the contract's own resolver. At quantity 1,
  // or on a variant with no tiers, this is exactly `price.gross` — which is why
  // the headline needs no special case for the common product.
  const unitPrice = resolveUnitPrice(selected.price.gross, selected.priceTiers, quantity);
  const lineTotal = multiply(unitPrice, quantity);

  async function handleAdd(): Promise<void> {
    if (selected === undefined) return;
    setStatus("adding");
    setErrorKey(null);
    try {
      // SEQUENTIAL, AND THE PRODUCT FIRST. There is no batch route — the cart
      // API takes one item per call — and every call mutates the same cart row,
      // so firing them together races on it. Doing the product first means a
      // failure part-way leaves the basket holding the thing the shopper came
      // for rather than only its accessories.
      await add(selected.id, quantity);
      // The 2x1 doubles the vials the shopper RECEIVES, and the free water
      // comes one per vial received (client, 2026-11-17: 1 bought + 1 free =
      // 2 waters). The cart API caps it to exactly that, so this asks for no
      // more than the server would allow.
      const vialsReceived = promotion === null ? quantity : quantity * 2;
      for (const entry of addOnSelection) {
        await add(entry.variantId, addOnQuantity(addOns, entry, vialsReceived));
      }
      // Straight to checkout, like the listing cards' quick add (client request, November 2026).
      setStatus("added");
      router.push("/checkout");
    } catch (error: unknown) {
      // The cart may now hold SOME of what was asked for. That is why the error
      // is shown rather than swallowed: the drawer beside it is the truth, and
      // a silent partial add is the one outcome a shopper cannot detect.
      setStatus("error");
      setErrorKey(addToCartMessageKey(error));
    }
  }

  return (
    <div>
      {/* STOCK FIRST, as a dot plus a word. It is the question that decides
          whether any of the rest matters, and the dot is what makes it legible
          at a glance without reading. */}
      <p className="flex items-center gap-2 text-sm">
        <span
          aria-hidden="true"
          className={`inline-block h-2 w-2 rounded-full ${
            stock === "soldOut"
              ? "bg-muted2"
              : stock === "backorder"
                ? "bg-amber-500"
                : "bg-emerald-500"
          }`}
        />
        <span className={stock === "soldOut" ? "text-muted2" : "text-ink"}>{t(stock)}</span>
      </p>

      <p data-testid="selected-price" className="mt-3 font-figure text-3xl text-ink">
        {formatMoney(unitPrice, currency, locale)}
      </p>
      {selected.price.compareAtGross !== null &&
        selected.price.compareAtGross > selected.price.gross && (
          <p className="mt-1 font-figure text-sm text-muted2 line-through">
            {formatMoney(selected.price.compareAtGross, currency, locale)}
          </p>
        )}
      {promotion !== null && <PromoProductNotice />}

      {showPicker && (
        <fieldset ref={pickerRef} className="mt-6">
          <legend className="text-xs font-medium uppercase tracking-widest text-muted2">
            {t("variantHeading")}
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {variants.map((variant, index) => {
              const label = labels[index] ?? variant.sku;
              // Gated on `hasChosen` too: `selected` is a price/stock PREVIEW
              // from first paint, and showing it pressed before the shopper has
              // clicked anything would visually claim a choice nobody made.
              const active = hasChosen && variant.id === selected.id;
              const thumb = variantMedia(product, variant);
              return (
                <button
                  key={variant.id}
                  type="button"
                  // `aria-pressed` rather than a radio group: these are toggle
                  // buttons visually, and a screen reader should hear the state
                  // the sighted user sees.
                  aria-pressed={active}
                  onClick={() => select(variant.id)}
                  disabled={!isPurchasable(variant)}
                  className={`flex items-center gap-2 rounded-full border py-1.5 pe-4 ps-1.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-line text-muted hover:border-ink hover:text-ink"
                  }`}
                >
                  {thumb && (
                    // DECORATIVE, so `alt=""`. The size beside it already names
                    // the option; alt text here would make a screen reader read
                    // every option twice.
                    <Image
                      src={thumb.url}
                      alt=""
                      width={28}
                      height={28}
                      className="h-7 w-7 shrink-0 rounded-full object-cover"
                    />
                  )}
                  <span className="flex flex-col items-start leading-tight">
                    <span>{label}</span>
                    {/* THE PRICE ON THE OPTION ITSELF. With several sizes,
                        "which one is this?" and "what does it cost?" are the
                        same question, and answering only the first makes a
                        shopper click every option to compare. */}
                    <span className="font-figure text-xs opacity-70">
                      {formatMoney(variant.price.gross, variant.price.currency, locale)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <PriceTierPicker
        basePriceGross={selected.price.gross}
        tiers={selected.priceTiers}
        currency={currency}
        locale={locale}
        quantity={quantity}
        onSelectQuantity={setQuantity}
        {...(product.stackDiscountEnabled
          ? { pinnedBestPriceQuantity: STACK_DISCOUNT_BEST_PRICE_QUANTITY }
          : {})}
      />

      <ProductAddOnsField
        addOns={addOns}
        locale={locale}
        selected={addOnSelection}
        onChange={setAddOnSelection}
        disabled={status === "adding"}
      />

      <div ref={buyRowRef} className="mt-6 flex flex-wrap items-center gap-3">
        {/* A STEPPER, NOT A BARE NUMBER FIELD. Quantity is what moves a shopper
            down the tier table, so the two controls that change it by one are
            the ones the table is arguing for. The text input stays for typing a
            larger figure directly. */}
        <div className="flex items-center rounded border border-line">
          <button
            type="button"
            aria-label={t("decrease")}
            disabled={quantity <= 1}
            onClick={() => setQuantity((current) => Math.max(1, current - 1))}
            className="px-3 py-3 text-ink transition hover:text-accent disabled:opacity-40"
          >
            −
          </button>
          <input
            type="number"
            min={1}
            max={MAX_LINE_QUANTITY}
            value={quantity}
            aria-label={t("quantity")}
            onChange={(event) => setQuantity(clampQuantity(event.target.value))}
            className="w-14 border-x border-line bg-paper py-3 text-center text-ink"
          />
          <button
            type="button"
            aria-label={t("increase")}
            disabled={quantity >= MAX_LINE_QUANTITY}
            onClick={() =>
              setQuantity((current) => Math.min(MAX_LINE_QUANTITY, current + 1))
            }
            className="px-3 py-3 text-ink transition hover:text-accent disabled:opacity-40"
          >
            +
          </button>
        </div>

        <button
          type="button"
          data-testid="add-to-cart"
          onClick={() => void handleAdd()}
          disabled={!buyable || status === "adding"}
          className="rounded bg-accent px-6 py-3 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {status === "adding"
            ? t("adding")
            : status === "added"
              ? t("added")
              : t("addSelected")}
        </button>
      </div>

      {/* Why the button above is disabled: nothing here is a validation ERROR
          (no `role="alert"`), it is telling the shopper what to do next — the
          picker itself already shows no option pressed, this just names the
          reason in words for anyone who missed that. */}
      {showPicker && !hasChosen && (
        <p className="mt-2 text-sm text-muted">{t("chooseVariant")}</p>
      )}

      {/* The line total, stated once the quantity is more than one — below that
          it would only restate the headline. */}
      {quantity > 1 && (
        <p className="mt-2 text-sm text-muted">
          {t("lineTotal")}{" "}
          <span data-testid="line-total" className="font-figure text-ink">
            {formatMoney(lineTotal, currency, locale)}
          </span>
        </p>
      )}

      {status === "error" && errorKey !== null && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {t(errorKey)}
        </p>
      )}

      {stickyVisible && (
        <div className="sticky-buy" data-testid="sticky-add-to-cart">
          <div className="sticky-buy__row">
            <span className="sticky-buy__name">{productName(product, locale)}</span>
            <span className="sticky-buy__price">
              {selected.price.compareAtGross !== null && selected.price.compareAtGross > unitPrice && (
                <s className="font-figure">{formatMoney(multiply(selected.price.compareAtGross, quantity), currency, locale)}</s>
              )}
              <b className="font-figure">{formatMoney(lineTotal, currency, locale)}</b>
            </span>
          </div>
          <div className="sticky-buy__row">
            {/* Until a size is chosen the "preview" variant is only a guess, so
                the chip would name a size nobody picked — and the add would be
                refused. The button then takes the shopper TO the picker. */}
            {(!showPicker || hasChosen) && variantLabel(selected, locale) !== null && (
              <span className="sticky-buy__chip">{variantLabel(selected, locale)}</span>
            )}
            {/* THE SAME `quantity` as the stepper above (client request,
                2026-11-04) — two controls on one value, so the bar and the
                panel can never disagree about what the button adds. */}
            <span className="sticky-buy__qty">
              <button
                type="button"
                aria-label={t("decrease")}
                disabled={quantity <= 1}
                onClick={() => setQuantity((current) => Math.max(1, current - 1))}
              >
                −
              </button>
              <span data-testid="sticky-quantity" aria-live="polite" className="font-figure">
                {quantity}
              </span>
              <button
                type="button"
                aria-label={t("increase")}
                disabled={quantity >= MAX_LINE_QUANTITY}
                onClick={() => setQuantity((current) => Math.min(MAX_LINE_QUANTITY, current + 1))}
              >
                +
              </button>
            </span>
            {showPicker && !hasChosen ? (
              <button
                type="button"
                onClick={() => pickerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
                className="sticky-buy__add"
              >
                {t("stickyChooseVariant")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleAdd()}
                disabled={!buyable || status === "adding"}
                className="sticky-buy__add"
              >
                {status === "adding" ? t("adding") : status === "added" ? t("added") : t("addSelected")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Clamped to the API's per-line ceiling AND its floor: posting 100 is a 400. */
function clampQuantity(raw: string): number {
  return Math.min(MAX_LINE_QUANTITY, Math.max(1, parseInt(raw, 10) || 1));
}

/** Which stock message the chosen variant deserves. */
function stockLabelKey(
  variant: PublicProductVariant,
): "soldOut" | "backorder" | "lowStock" | "inStock" {
  if (variant.inventory.available > 0) {
    return variant.inventory.available < LOW_STOCK_THRESHOLD ? "lowStock" : "inStock";
  }
  return variant.inventory.allowBackorder ? "backorder" : "soldOut";
}
