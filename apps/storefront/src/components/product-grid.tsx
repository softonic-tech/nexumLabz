"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ProductCard } from "@/components/product-card";
import type { Product } from "@/lib/types";

interface ProductGridProps {
  products: Product[];
  /** Show category filter pills (default true). */
  showFilters?: boolean;
}

export function ProductGrid({ products, showFilters = true }: ProductGridProps) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [category, setCategory] = useState<string>("all");

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of products) {
      for (const c of p.categories) seen.set(c.slug, c.name);
    }
    return [...seen.entries()];
  }, [products]);

  const visible =
    category === "all"
      ? products
      : products.filter((p) => p.categories.some((c) => c.slug === category));

  return (
    <div>
      {showFilters && (
        <div className="flex flex-wrap gap-2">
          <FilterButton active={category === "all"} onClick={() => setCategory("all")}>
            {t("allCategories")}
          </FilterButton>
          {categories.map(([slug, name]) => (
            <FilterButton key={slug} active={category === slug} onClick={() => setCategory(slug)}>
              {name}
            </FilterButton>
          ))}
        </div>
      )}
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {visible.map((p) => (
          <ProductCard key={p.id} product={p} locale={locale} />
        ))}
      </div>
    </div>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-4 py-1.5 text-sm transition ${
        active
          ? "border-accent bg-accent/10 text-accent"
          : "border-line text-muted hover:border-ink hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
