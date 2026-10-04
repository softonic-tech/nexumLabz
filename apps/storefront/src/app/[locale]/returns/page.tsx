import { getTranslations } from "next-intl/server";
import { LegalDocumentPage } from "@/components/legal-document-page";

interface PageProps { params: Promise<{ locale: string }> }

export async function generateMetadata({ params }: PageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legal" });
  return { title: t("returns.title") };
}

export default async function ReturnsPolicyPage({ params }: PageProps) {
  const { locale } = await params;
  return <LegalDocumentPage locale={locale} document="returns" />;
}
