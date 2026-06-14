import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { getProducts } from "@/lib/wp/store-api";
import { ProductGrid } from "@/components/product-grid";

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "bundles" });
  return { title: t("title") };
}

export default async function BundlesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "bundles" });

  let bundles: Awaited<ReturnType<typeof getProducts>> = [];
  try {
    const all = await getProducts();
    bundles = all.filter((p) => p.categories.some((c) => c.slug === "bundles"));
  } catch {
    // leave empty; ISR retries
  }

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">{t("heading")}</h1>
      <p className="mt-2 max-w-2xl text-zinc-400">{t("intro")}</p>
      <div className="mt-8">
        {bundles.length > 0 ? (
          <ProductGrid products={bundles} showFilters={false} />
        ) : (
          <p className="rounded-lg border border-line bg-surface p-10 text-center text-zinc-400">
            {t("empty")}
          </p>
        )}
      </div>
    </div>
  );
}
