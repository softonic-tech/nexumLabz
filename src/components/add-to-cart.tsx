"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useCart } from "@/components/cart-provider";

type Status = "idle" | "adding" | "added" | "error";

export function AddToCart({ productId }: { productId: number }) {
  const t = useTranslations("product");
  const { add } = useCart();
  const [rawQty, setRawQty] = useState("1");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  const qty = Math.max(1, parseInt(rawQty, 10) || 1);

  async function handleAdd() {
    setStatus("adding");
    setError(null);
    try {
      await add(productId, qty);
      setStatus("added");
      setTimeout(() => setStatus("idle"), 2000);
    } catch (e: unknown) {
      setStatus("error");
      setError(e instanceof Error ? e.message : t("addError"));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        type="number"
        min={1}
        value={rawQty}
        onChange={(e) => setRawQty(e.target.value)}
        onBlur={() => setRawQty(String(qty))}
        aria-label={t("quantity")}
        className="w-20 rounded border border-line bg-surface px-3 py-3 text-white"
      />
      <button
        onClick={handleAdd}
        disabled={status === "adding"}
        className="rounded bg-accent px-6 py-3 text-sm font-medium text-base transition hover:opacity-90 disabled:opacity-50"
      >
        {status === "adding" ? t("adding") : status === "added" ? t("added") : t("addToCart")}
      </button>
      {status === "error" && error && (
        <span role="alert" className="text-sm text-red-400">{error}</span>
      )}
    </div>
  );
}
