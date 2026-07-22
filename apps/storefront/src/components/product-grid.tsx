"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { ProductCard } from "@/components/product-card";
import { categoryName } from "@/lib/catalog/view";

/**
 * The sentinel slug for "no category filter".
 *
 * A constant rather than a bare `"all"` in four places, because it is also the
 * value `<ProductCatalog>` maps to "omit `category` from the query" — the two
 * components have to agree on it, and a category genuinely slugged `all` would
 * otherwise collide silently.
 */
export const ALL_CATEGORIES = "all";

export interface CategoryPillOption {
  readonly slug: string;
  /** Already resolved for the active locale by the caller. */
  readonly name: string;
}

interface CategoryPillsProps {
  readonly options: readonly CategoryPillOption[];
  readonly selected: string;
  readonly onSelect: (slug: string) => void;
  /** Disables every pill while a query is in flight. */
  readonly disabled?: boolean;
}

/**
 * The category pill row.
 *
 * Extracted from `ProductGrid` so `ProductCatalog` can render the same control
 * over the CANONICAL category list (`GET /v1/categories`) instead of over
 * whichever categories happen to appear on the products currently loaded.
 * Presentation only: it holds no state and decides nothing about what a
 * selection means.
 */
export function CategoryPills({ options, selected, onSelect, disabled = false }: CategoryPillsProps) {
  const t = useTranslations("common");

  return (
    <div className="flex flex-wrap gap-2">
      <FilterButton
        active={selected === ALL_CATEGORIES}
        disabled={disabled}
        onClick={() => onSelect(ALL_CATEGORIES)}
      >
        {t("allCategories")}
      </FilterButton>
      {options.map((option) => (
        <FilterButton
          key={option.slug}
          active={selected === option.slug}
          disabled={disabled}
          onClick={() => onSelect(option.slug)}
        >
          {option.name}
        </FilterButton>
      ))}
    </div>
  );
}

interface ProductGridProps {
  products: readonly PublicProduct[];
  /** Show category filter pills (default true). */
  showFilters?: boolean;
}

/**
 * The catalog grid, with optional client-side category pills.
 *
 * THE PILLS HERE FILTER THE PRODUCTS ALREADY ON THE PAGE, and that is only
 * honest when the caller holds the COMPLETE set — the home page's curated rows,
 * a single fetched category. It is not honest over a paginated catalog: filtering
 * 24 loaded rows of a 200-row catalog shows a shopper "the" category and hides
 * every member still behind the cursor.
 *
 * So the paginated surface does NOT use this control. `<ProductCatalog>` renders
 * `<CategoryPills>` itself against the canonical category list and turns a
 * selection into a QUERY, passing `showFilters={false}` here. This local filter
 * survives for the complete-set callers, where it is a genuine narrowing of what
 * is in hand rather than a partial view wearing the same UI.
 */
export function ProductGrid({ products, showFilters = true }: ProductGridProps) {
  // `useLocale` is typed `string` — next-intl cannot know our vocabulary.
  // Narrow rather than assert: an unexpected segment falls back to the default
  // instead of reaching a locale-keyed record as a key that is not in it.
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;

  const [category, setCategory] = useState<string>(ALL_CATEGORIES);

  // Keyed by SLUG, valued by the locale-resolved name: two categories can share
  // a display name across a translation gap, and the slug is what filtering uses.
  const categories = useMemo<readonly CategoryPillOption[]>(() => {
    const seen = new Map<string, string>();
    for (const product of products) {
      for (const entry of product.categories) {
        seen.set(entry.slug, categoryName(entry, locale));
      }
    }
    return [...seen.entries()].map(([slug, name]) => ({ slug, name }));
  }, [products, locale]);

  const visible =
    category === ALL_CATEGORIES
      ? products
      : products.filter((product) => product.categories.some((c) => c.slug === category));

  return (
    <div>
      {showFilters && (
        <CategoryPills options={categories} selected={category} onSelect={setCategory} />
      )}
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {visible.map((product) => (
          <ProductCard key={product.id} product={product} locale={locale} />
        ))}
      </div>
    </div>
  );
}

function FilterButton({
  active,
  onClick,
  disabled = false,
  children,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`rounded-full border px-4 py-1.5 text-sm transition disabled:opacity-50 ${
        active
          ? "border-accent bg-accent/10 text-accent"
          : "border-line text-muted hover:border-ink hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
