import { getTranslations, setRequestLocale } from "next-intl/server";

interface ShippingReturnsPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: ShippingReturnsPageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legal" });
  return { title: t("shipping.title") };
}

export default async function ShippingReturnsPage({
  params,
}: ShippingReturnsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "legal" });

  const asArray = <T,>(value: unknown): T[] =>
    Array.isArray(value) ? (value as T[]) : [];
  const sections = asArray<{ heading: string; text: string }>(
    t.raw("shipping.sections")
  );

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-3xl px-6 py-20">
        <h1
          className="reveal mb-10 text-3xl font-semibold text-white sm:text-4xl"
          style={{ animationDelay: "0s" }}
        >
          {t("shipping.title")}
        </h1>

        <div className="reveal space-y-8" style={{ animationDelay: "0.1s" }}>
          {sections.map((section) => (
            <div key={section.heading}>
              <h2 className="mb-2 text-lg font-semibold text-white">
                {section.heading}
              </h2>
              <p className="leading-relaxed text-zinc-400">{section.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
