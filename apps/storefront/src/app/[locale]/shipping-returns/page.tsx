import { getTranslations } from "next-intl/server";
import { LegalDocumentPage } from "@/components/legal-document-page";

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legal" });
  return { title: t("shipping.title") };
}

export default async function ShippingReturnsPage({ params }: PageProps) {
  const { locale } = await params;
  return <LegalDocumentPage locale={locale} document="shipping" />;
}
