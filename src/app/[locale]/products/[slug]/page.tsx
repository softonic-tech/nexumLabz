import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getProductBySlug, getProducts } from "@/lib/wp/store-api";
import { formatPrice } from "@/lib/pricing";
import { AddToCart } from "@/components/add-to-cart";

export const revalidate = 60;

export async function generateStaticParams() {
  try {
    const products = await getProducts();
    return products.map((p) => ({ slug: p.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  return { title: product?.name ?? "Product" };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "product" });
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const image = product.images[0];
  const price = formatPrice(product.prices);

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <div className="grid gap-10 lg:grid-cols-2">
        <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-surface">
          {image ? (
            <Image
              src={image.src}
              alt={image.alt || product.name}
              fill
              className="object-cover"
              sizes="(max-width: 1024px) 100vw, 50vw"
              priority
            />
          ) : (
            <div className="flex h-full items-center justify-center font-mono text-sm text-zinc-600">
              NEXUM LABS
            </div>
          )}
        </div>
        <div>
          <h1 className="text-3xl font-semibold text-white">{product.name}</h1>
          {price && <p className="mt-4 font-mono text-3xl text-white">{price}</p>}
          {product.short_description && (
            <div
              className="mt-4 text-zinc-400"
              dangerouslySetInnerHTML={{ __html: product.short_description }}
            />
          )}
          <div className="mt-8">
            <AddToCart productId={product.id} />
          </div>
          <p className="mt-8 border-t border-line pt-6 text-xs text-zinc-500">
            {t("usageNote")}
          </p>
        </div>
      </div>
      {product.description && (
        <div
          className="mt-16 max-w-3xl border-t border-line pt-10 text-zinc-300"
          dangerouslySetInnerHTML={{ __html: product.description }}
        />
      )}
    </div>
  );
}
