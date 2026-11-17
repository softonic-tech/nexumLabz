import type { Locale, PublicProduct } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";

import type { FaqEntry } from "@/components/faq-accordion";

import type { MoleculePage } from "./certificate-pages";
import { dosageLabel, dosagePages } from "./dosage";
import { languageTag, purchasableVariants } from "./view";

/** The `product.ownFaq` messages, read by the caller. */
type Translate = (key: string, values?: Record<string, string | number>) => string;

interface ProductQuestionsOptions {
  readonly product: PublicProduct;
  readonly name: string;
  readonly locale: Locale;
  /** The product's published lot analyses, when it has any. */
  readonly analyses: MoleculePage | undefined;
  readonly t: Translate;
}

/**
 * The questions only THIS product can answer — its dosages, its price, its
 * published analyses — written from the product's own data.
 *
 * The store's standing questions (`product.faqItems`) read the same on every
 * product page; a page whose whole FAQ is shared with thirty others gives a
 * search engine nothing to tell them apart by. These come first, and each is
 * left out when the product has nothing true to say for it.
 */
export function productQuestions({ product, name, locale, analyses, t }: ProductQuestionsOptions): FaqEntry[] {
  const questions: FaqEntry[] = [];

  const dosages = dosagePages(product).flatMap((page) => dosageLabel(page.variant, locale) ?? []);
  if (dosages.length > 1) {
    questions.push({
      question: t("dosages.question", { name }),
      answer: t("dosages.answer", {
        name,
        dosages: new Intl.ListFormat(languageTag(locale), { type: "conjunction" }).format(dosages),
      }),
    });
  }

  // `purchasableVariants` is cheapest-first, so the first one is the "from" price.
  const cheapest = purchasableVariants(product).at(0);
  if (cheapest !== undefined) {
    questions.push({
      question: t("price.question", { name }),
      answer: t(dosages.length > 1 ? "price.answerFrom" : "price.answer", {
        name,
        price: formatMoney(cheapest.price.gross, cheapest.price.currency, locale),
      }),
    });
  }

  questions.push({
    question: t("analysis.question", { name }),
    answer:
      analyses === undefined || analyses.lots.length === 0
        ? t("analysis.answerUnpublished", { name })
        : t("analysis.answerPublished", { name, count: analyses.lots.length }),
  });

  return questions;
}
