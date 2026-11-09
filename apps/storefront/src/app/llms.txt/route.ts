import { absoluteUrl, siteOrigin } from "@/lib/site";

/**
 * `/llms.txt` — convention de la communauté AI pour indiquer aux LLM quelles
 * pages lire pour comprendre le site. Les crawlers de ChatGPT, Claude et
 * Perplexity l’utilisent pour s’abonner aux signaux essentiels sans parcourir
 * l’index entier. Pas un standard IETF mais en voie de devenir la norme de facto
 * pour GEO (Generative Engine Optimization).
 */
export async function GET() {
  const origin = siteOrigin();
  const en = (path: string) => absoluteUrl("en", path);

  const body = [
    "# Nexum Labs",
    "",
    "> European supplier of research-grade peptides. Every batch independently tested (HPLC + LC-MS) by Janoshik Analytical, with a verifiable certificate of analysis published before shipping. More than 3 years in operation, 99.5% average purity. EU-domestic shipping with tracking.",
    "",
    "## Trust & verification",
    "",
    `- [Is Nexum Labs legit?](${en("/legit")}): the whole proof on one page.`,
    `- [Peptide lab analysis](${en("/peptide-lab-analysis")}): how HPLC and LC-MS work, who Janoshik is.`,
    `- [Certificates](${en("/coa")}): the full register of published COAs.`,
    `- [FAQ](${en("/faq")}): common questions on purity, testing, shipping, compliance.`,
    "",
    "## Catalog",
    "",
    `- [All products](${en("/products")}): the complete catalog.`,
    `- [Bundles](${en("/bundles")}): curated product combinations.`,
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
