/** WooCommerce Store API price block (amounts are strings in minor units). */
export interface ProductPrices {
  price: string;
  regular_price: string;
  sale_price: string;
  currency_code: string;
  currency_symbol: string;
  currency_minor_unit: number;
}

export interface ProductImage {
  id: number;
  src: string;
  alt: string;
}

export interface ProductCategory {
  id: number;
  name: string;
  slug: string;
}

/** Store API product. Prices are public (no gating in this storefront). */
export interface Product {
  id: number;
  name: string;
  slug: string;
  short_description: string;
  description: string;
  on_sale: boolean;
  prices: ProductPrices;
  images: ProductImage[];
  categories: ProductCategory[];
}

/** CoCart v2 cart item (subset). */
export interface CartItem {
  item_key: string;
  id: number;
  name: string;
  quantity: { value: number };
  totals: { total: string };
  featured_image: string;
}

/** CoCart v2 cart (subset). */
export interface Cart {
  items: CartItem[];
  item_count: number;
  totals: {
    total: string;
    currency_code: string;
    currency_minor_unit: number;
  };
}
