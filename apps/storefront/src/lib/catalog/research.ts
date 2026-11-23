import type { Locale, PublicProduct } from "@nexum/contracts";
import { productName } from "./view";

const citations = {
  "39019866": "Li W · Cell Discov · 2024",
  "35985340": "Coskun T · Cell Metab · 2022",
  "21030672": "Chang CH · J Appl Physiol (1985) · 2011",
  "34288673": "Kruse T · J Med Chem · 2021",
  "33727283": "Fletcher MM · J Pharmacol Exp Ther · 2021",
  "6231028": "Lance VA · Biochem Biophys Res Commun · 1984",
  "9849822": "Raun K · Eur J Endocrinol · 1998",
  "22962027": "Esposito S · Drug Test Anal · 2012",
  "8227353": "Maquart FX · J Clin Invest · 1993",
  "18061177": "Dalmasso G · Gastroenterology · 2008",
  "568769": "Schoenenberger GA · Pflugers Arch · 1978",
  "962076": "Hissin PJ · Anal Biochem · 1976",
  "2555512": "Al-Obeidi F · J Med Chem · 1989",
  "6777774": "Sawyer TK · Proc Natl Acad Sci U S A · 1980",
  "17603859": "Huang PJ · Photomed Laser Surg · 2007",
  "25310602": "Tabbì G · J Inorg Biochem · 2015",
  "24291245": "Kolomin T · Mol Immunol · 2014",
  "29983246": "Kim KH · Cell Metab · 2018",
  "25738459": "Lee C · Cell Metab · 2015",
  "17214611": "Ferdinandi ES · Basic Clin Pharmacol Toxicol · 2007",
  "30473097": "Coskun T · Mol Metab · 2018",
  "28695502": "VanLinden MR · Methods Mol Biol · 2017",
} as const;

const byProduct: Readonly<Record<string, readonly (keyof typeof citations)[]>> = {
  "reta": ["39019866", "35985340"],
  "ghkcu": ["8227353", "17603859"],
  "bpc": ["21030672"],
  "cagrilintida": ["34288673", "33727283"],
  "mots-c": ["25738459", "29983246"],
  "tb500": ["22962027"],
  "cjc-1295ipamorelina": ["6231028", "9849822"],
  "glow": ["21030672", "22962027", "8227353"],
  "klow": ["21030672", "22962027", "8227353", "18061177"],
  "wolverine": ["21030672", "22962027"],
  "dsip": ["568769"],
  "glutathion": ["962076"],
  "mt1": ["6777774"],
  "mt2": ["2555512"],
  "semax": ["25310602"],
  "selank": ["24291245"],
  "tesamorelina": ["17214611"],
  "tirzepatida": ["30473097"],
  "nad": ["28695502"],
};

export function literatureFor(product: PublicProduct, components: readonly PublicProduct[] = []) {
  const slugs = product.kind === "PACK" ? components.map((part) => part.slug) : [product.slug];
  const ids = new Set(slugs.flatMap((slug) => byProduct[slug] ?? []));
  return Array.from(ids, (pmid) => ({ pmid, citation: citations[pmid] }));
}

const aliases: Readonly<Record<string, readonly string[]>> = {
  reta: ["retatrutide", "retatrutida", "LY3437943"],
  bpc: ["BPC-157"],
  ghkcu: ["GHK-Cu"],
  "mots-c": ["MOTS-c"],
};

function words(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function articleMentionsProduct(title: string, product: PublicProduct, locale: Locale): boolean {
  // Certains packs portent le nom d’un ingrédient seul. Le lien éditorial doit désigner le composé étudié.
  if (!product.listed || product.kind === "PACK") return false;
  const heading = ` ${words(title)} `;
  return [productName(product, locale), ...(aliases[product.slug] ?? [])].some((name) => {
    const term = words(name);
    return term.length > 2 && heading.includes(` ${term} `);
  });
}
