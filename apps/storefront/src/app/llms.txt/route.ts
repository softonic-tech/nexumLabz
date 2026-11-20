import { fetchAllProducts, fetchCategories } from "@/lib/api";
import { categoryName, pickTranslation } from "@/lib/catalog/view";
import { selectHomeCategories } from "@/lib/home";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { absoluteUrl, blogFeedUrl, siteOrigin } from "@/lib/site";

/**
 * `/llms.txt` — the llmstxt.org convention: a short, plain-text map of the pages
 * an AI assistant should read to describe the store, so an answer about Nexum
 * Labs cites the trust and testing pages rather than whatever it crawled first.
 */
/** Rebuilt hourly: the catalog it lists changes, the rest does not. */
export const revalidate = 3600;

export async function GET() {
  const origin = siteOrigin();
  const en = (path: string) => absoluteUrl("en", path);

  // The catalog by name, so an assistant can cite a product's own page rather
  // than the catalog's. A catalog that cannot be read leaves the two lists out.
  const [products, categories] = await Promise.all([
    fetchAllProducts({ locale: "en" }).catch(() => []),
    fetchCategories({ locale: "en" })
      .then(selectHomeCategories)
      .catch(() => []),
  ]);

  const body = [
    "# Nexum Labs",
    "",
    "> Research-grade peptides shipped from a logistics centre in the European Union to 8 EU countries, with tracking. Every batch independently tested (HPLC + LC-MS) by Janoshik Analytical, with a verifiable certificate of analysis published per lot. More than 3 years in operation, 99.5% average purity. Operated by Nexum Labs LLC (New Mexico, United States).",
    "",
    "## Trust & verification",
    "",
    `- [Is Nexum Labs legit?](${en(LOCALIZED_PAGES.legit.en)}): the whole proof on one page.`,
    `- [Peptide lab analysis](${en(LOCALIZED_PAGES.labAnalysis.en)}): how HPLC and LC-MS work, who Janoshik is.`,
    `- [Certificates](${en("/coa")}): the full register of published COAs, with one page per compound and per lot.`,
    `- [Why trust Nexum Labs](${en("/trust")}) and [About](${en("/about")}).`,
    "",
    "## Guides",
    "",
    `- [How to read a certificate of analysis (COA)](${en(LOCALIZED_PAGES.readCoa.en)})`,
    `- [How to verify a research peptide supplier](${en(LOCALIZED_PAGES.verifySupplier.en)})`,
    `- [FAQ](${en("/faq")}): common questions on purity, testing, shipping, compliance.`,
    "",
    "## Catalog",
    "",
    `- [All products](${en("/products")}): the complete catalog.`,
    `- [Bundles](${en("/bundles")}): curated product combinations.`,
    ...categories.map(
      (category) => `- [${categoryName(category, "en")}](${en(`/categories/${category.slug}`)}): category.`,
    ),
    ...(products.length === 0 ? [] : ["", "## Products", ""]),
    ...products.map((product) => {
      const copy = pickTranslation(product, "en");
      const summary = copy === undefined || copy.shortDescription === "" ? "" : `: ${copy.shortDescription}`;
      return `- [${copy?.name ?? product.slug}](${en(`/products/${product.slug}`)})${summary}`;
    }),
    "",
    "## Blog",
    "",
    `- [Blog](${en("/blog")}): research guides. RSS: ${blogFeedUrl("es")} (Spanish), ${blogFeedUrl("en")}, ${blogFeedUrl("fr")}, ${blogFeedUrl("nl")}.`,
    "",
    "## Policy",
    "",
    `- [Terms of service](${en("/terms")})`,
    `- [Privacy policy](${en("/privacy")})`,
    `- [Disclaimer](${en("/disclaimer")}): research use only, not for human or veterinary consumption.`,
    `- [Shipping & delivery](${en("/shipping-returns")})`,
    "",
    "## Other languages",
    "",
    `- Español: ${origin}/es`,
    `- Français: ${origin}/fr`,
    `- Nederlands: ${origin}/nl`,
    "",
  ].join("\n");

  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
