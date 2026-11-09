/**
 * A URL segment from a free-text label: "10 mg" → "10-mg", "RET15-001" →
 * "ret15-001", "Ácido" → "acido". Empty when the label has no letter or digit.
 */
export function slugify(label: string): string {
  return label
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
