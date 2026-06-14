"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";
import { buildCheckoutUrl, getStoredCartKey } from "@/lib/wp/cocart";
import { formatAmount } from "@/lib/pricing";

export default function CartPage() {
  const t = useTranslations("cart");
  const { cart, update, remove } = useCart();
  const items = cart?.items ?? [];

  function checkout() {
    const key = getStoredCartKey();
    if (key) window.location.assign(buildCheckoutUrl(key));
  }

  const money = (amount: string) =>
    cart ? formatAmount(amount, cart.totals.currency_minor_unit, cart.totals.currency_code) : "";

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">{t("heading")}</h1>

      {items.length === 0 ? (
        <div className="mt-10 rounded-lg border border-line bg-surface p-10 text-center">
          <p className="text-zinc-400">{t("empty")}</p>
          <Link
            href="/products"
            className="mt-4 inline-block rounded bg-accent px-6 py-3 text-sm font-medium text-base hover:opacity-90"
          >
            {t("browse")}
          </Link>
        </div>
      ) : (
        <>
          <ul className="mt-8 divide-y divide-line rounded-lg border border-line bg-surface">
            {items.map((item) => (
              <li key={item.item_key} className="flex items-center gap-4 p-4">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded bg-base">
                  {item.featured_image && (
                    <Image src={item.featured_image} alt={item.name} fill className="object-cover" sizes="64px" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-white">{item.name}</p>
                  <div className="mt-1 flex items-center gap-2 text-sm">
                    <button
                      aria-label={t("decrease")}
                      onClick={() => update(item.item_key, Math.max(1, item.quantity.value - 1))}
                      className="rounded border border-line px-2 text-zinc-300 hover:border-accent"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-zinc-300">{item.quantity.value}</span>
                    <button
                      aria-label={t("increase")}
                      onClick={() => update(item.item_key, item.quantity.value + 1)}
                      className="rounded border border-line px-2 text-zinc-300 hover:border-accent"
                    >
                      +
                    </button>
                    <button
                      onClick={() => remove(item.item_key)}
                      className="ml-3 text-zinc-500 hover:text-red-400"
                    >
                      {t("remove")}
                    </button>
                  </div>
                </div>
                <span className="font-mono text-white">{money(item.totals.total)}</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 flex items-center justify-between rounded-lg border border-line bg-surface p-6">
            <div>
              <p className="text-sm text-zinc-400">{t("total")}</p>
              <p className="font-mono text-2xl text-white">{cart && money(cart.totals.total)}</p>
            </div>
            <button
              onClick={checkout}
              className="rounded bg-accent px-8 py-3 text-sm font-medium text-base hover:opacity-90"
            >
              {t("checkout")}
            </button>
          </div>
          <p className="mt-3 text-xs text-zinc-500">{t("secureNote")}</p>
        </>
      )}
    </div>
  );
}
