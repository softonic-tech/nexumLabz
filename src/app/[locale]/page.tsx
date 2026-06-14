import { getTranslations, setRequestLocale } from "next-intl/server";

interface HomePageProps {
  params: Promise<{ locale: string }>;
}

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("home");
  return (
    <div className="mx-auto max-w-7xl px-6 py-24">
      <h1 className="font-mono text-2xl tracking-widest text-white">
        NEXUM<span className="text-accent">LABS</span>
      </h1>
      <p className="mt-4 font-mono text-sm tracking-widest text-accent">{t("kicker")}</p>
    </div>
  );
}
