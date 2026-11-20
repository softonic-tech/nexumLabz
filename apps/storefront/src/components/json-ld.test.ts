import { describe, expect, it } from "vitest";
import { breadcrumbSchema, faqPageSchema } from "@/components/json-ld";

describe("breadcrumbSchema", () => {
  it("numbers the trail from the home page, starting at 1", () => {
    const schema = breadcrumbSchema([
      { name: "Nexum Labs", url: "https://shop.test/" },
      { name: "Products", url: "https://shop.test/products" },
    ]);

    expect(schema["itemListElement"]).toEqual([
      { "@type": "ListItem", position: 1, name: "Nexum Labs", item: "https://shop.test/" },
      { "@type": "ListItem", position: 2, name: "Products", item: "https://shop.test/products" },
    ]);
  });
});

describe("faqPageSchema", () => {
  it("publishes each visible question with its answer", () => {
    const schema = faqPageSchema([{ question: "Q?", answer: "A." }]);

    expect(schema["mainEntity"]).toEqual([
      { "@type": "Question", name: "Q?", acceptedAnswer: { "@type": "Answer", text: "A." } },
    ]);
  });
});
