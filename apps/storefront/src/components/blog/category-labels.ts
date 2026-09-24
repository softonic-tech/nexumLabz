import type { BlogCategory } from "@nexum/contracts";

/**
 * The translated label for each blog category chip (decision D8b).
 *
 * A TOTAL `Record` over the closed enum, written out rather than derived: a
 * category added to the contract is a compile error here until it is given a
 * label, never a blank chip. `translate` is the page's own `t` for the `blog`
 * namespace — server pages hold the translator, and pure cards receive the
 * resulting string as a prop.
 */
export function blogCategoryLabels(
  translate: (key: `categories.${BlogCategory}`) => string,
): Readonly<Record<BlogCategory, string>> {
  return {
    PEPTIDES: translate("categories.PEPTIDES"),
    RESEARCH_GUIDES: translate("categories.RESEARCH_GUIDES"),
    NEWS: translate("categories.NEWS"),
  };
}
