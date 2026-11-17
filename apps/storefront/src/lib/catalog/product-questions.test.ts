import { describe, expect, it } from "vitest";
import { buildProduct, buildVariant } from "@/test/catalog-fixtures";
import { productQuestions } from "./product-questions";

/** Echoes the key and its values, so a test reads which message was chosen. */
const t = (key: string, values?: Record<string, string | number>) =>
  values === undefined ? key : `${key}:${JSON.stringify(values)}`;

describe("productQuestions", () => {
  it("states the product's own price, as the page shows it", () => {
    const product = buildProduct({ variants: [buildVariant({ priceGross: 3450 })] });

    const questions = productQuestions({ product, name: "BPC-157", locale: "en", analyses: undefined, t });

    const price = questions.find((entry) => entry.question.startsWith("price.question"));
    expect(price?.answer).toContain("price.answer:");
    expect(price?.answer).toContain("34.50");
  });

  it("asks about dosages only when there is more than one to choose from", () => {
    const product = buildProduct({ variants: [buildVariant({ priceGross: 3450 })] });

    const questions = productQuestions({ product, name: "BPC-157", locale: "en", analyses: undefined, t });

    expect(questions.some((entry) => entry.question.startsWith("dosages.question"))).toBe(false);
  });

  it("does not claim a published report the register does not hold", () => {
    const product = buildProduct({ variants: [buildVariant({ priceGross: 3450 })] });

    const questions = productQuestions({ product, name: "BPC-157", locale: "en", analyses: undefined, t });

    const analysis = questions.find((entry) => entry.question.startsWith("analysis.question"));
    expect(analysis?.answer).toContain("analysis.answerUnpublished");
  });
});
