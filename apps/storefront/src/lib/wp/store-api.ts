import { productListSchema, type Product } from "@/lib/types";

function wpUrl(): string {
  const url = process.env.NEXT_PUBLIC_WP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_WP_URL is not set");
  return url;
}

export interface GetProductsOptions {
  perPage?: number;
  orderby?: "date" | "popularity" | "title";
}

const ISR = { next: { revalidate: 60, tags: ["products"] as string[] } };

/** Fetch products from the public Store API. */
export async function getProducts(options: GetProductsOptions = {}): Promise<Product[]> {
  const url = new URL("/wp-json/wc/store/v1/products", wpUrl());
  url.searchParams.set("per_page", String(options.perPage ?? 100));
  if (options.orderby) url.searchParams.set("orderby", options.orderby);
  const res = await fetch(url.toString(), ISR);
  if (!res.ok) throw new Error(`Store API request failed (${res.status})`);
  // `res.json()` is typed `any` by the DOM lib; capture it as `unknown` and earn
  // the `Product[]` type by parsing, rather than asserting it.
  const data: unknown = await res.json();
  return productListSchema.parse(data);
}

/** Fetch a single product by slug (Store API filters by slug, returns an array). */
export async function getProductBySlug(slug: string): Promise<Product | null> {
  const url = new URL("/wp-json/wc/store/v1/products", wpUrl());
  url.searchParams.set("slug", slug);
  const res = await fetch(url.toString(), ISR);
  if (!res.ok) throw new Error(`Store API request failed (${res.status})`);
  const data: unknown = await res.json();
  const products = productListSchema.parse(data);
  return products[0] ?? null;
}
