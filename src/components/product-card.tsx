import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { formatPrice } from "@/lib/pricing";
import type { Product } from "@/lib/types";

interface ProductCardProps {
  product: Product;
}

/**
 * Specimen-label product card: mono metadata strip (category + REF),
 * dashed rule, price; accent border-sweep on hover.
 */
export function ProductCard({ product }: ProductCardProps) {
  const image = product.images[0];
  const category = product.categories[0];
  const price = formatPrice(product.prices);
  return (
    <Link
      href={`/products/${product.slug}`}
      className="group relative overflow-hidden rounded-lg border border-line bg-surface transition hover:border-accent"
    >
      <div className="relative aspect-square overflow-hidden bg-base">
        {image ? (
          <Image
            src={image.src}
            alt={image.alt || product.name}
            fill
            className="object-cover transition duration-500 group-hover:scale-105"
            sizes="(max-width: 640px) 50vw, 25vw"
          />
        ) : (
          <div className="flex h-full items-center justify-center font-mono text-xs text-zinc-600">
            NEXUM LABS
          </div>
        )}
      </div>
      <div className="border-t border-line p-4">
        <div className="flex items-baseline justify-between font-mono text-[10px] uppercase tracking-widest text-zinc-500">
          <span>{category?.name}</span>
          <span>REF {String(product.id).padStart(4, "0")}</span>
        </div>
        <h3 className="mt-2 text-sm font-medium text-white">{product.name}</h3>
        <div className="mt-2 border-t border-dashed border-line pt-2">
          {price ? (
            <span className="font-mono text-white">{price}</span>
          ) : (
            <span className="text-sm text-zinc-500">—</span>
          )}
        </div>
      </div>
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-accent transition-transform duration-500 group-hover:scale-x-100" />
    </Link>
  );
}
