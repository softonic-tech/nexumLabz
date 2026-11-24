import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { OrganizationJsonLd } from "./organization-json-ld";
import { absoluteUrl } from "@/lib/site";

it("référence les conditions de retour publiées dans la langue de la page", () => {
  const { container } = render(<OrganizationJsonLd locale="nl" />);
  const json: unknown = JSON.parse(container.querySelector("script")?.textContent ?? "null");
  expect(json).toMatchObject({
    "@graph": [
      {
        hasMerchantReturnPolicy: {
          "@type": "MerchantReturnPolicy",
          applicableCountry: ["BE", "FR", "DE", "IT", "LU", "NL", "PT", "ES"],
          merchantReturnLink: absoluteUrl("nl", "/returns"),
        },
      },
      { "@type": "WebSite" },
    ],
  });
});
