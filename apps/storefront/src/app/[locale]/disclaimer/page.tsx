import { getTranslations } from "next-intl/server";
import { LegalDocumentPage } from "@/components/legal-document-page";
import { pageMetadata } from "@/lib/page-metadata";

interface PageProps { params: Promise<{ locale: string }> }

export async function generateMetadata({ params }: PageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legal" });
  return pageMetadata({ locale, path: "/disclaimer", title: t("disclaimer.title"), description: t("disclaimer.description") });
}

export default async function DisclaimerPage({ params }: PageProps) {
  const { locale } = await params;
  return <LegalDocumentPage locale={locale} document="disclaimer" />;
}
