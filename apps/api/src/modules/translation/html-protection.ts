/**
 * Keep the parts of an HTML description that are NOT copy away from DeepL.
 *
 * Product descriptions are whole HTML documents whose `<style>` block is ~80%
 * of their length. Sent as plain text, every translation was billed for the CSS
 * and DeepL re-flowed it — which is how a 500 000-character free month ran out
 * (2026-11-03). Two measures, used together by the DeepL gateway:
 *   1. the request says `tag_handling: "html"`, so DeepL bills and translates
 *      only the visible text and leaves markup alone;
 *   2. each `<style>` / `<script>` element is swapped, before sending, for an
 *      EMPTY element of the same kind carrying an index, and put back
 *      byte-for-byte afterwards. An empty `<style>` is still valid where the
 *      original sat (in `<head>`), so DeepL's HTML parser has no reason to move
 *      it, and CSS and code never pass through a translator at all.
 *
 * Measured on Glutathion's real description: 9 235 characters sent before, 570
 * billed after, translated text intact, `<!DOCTYPE>` and placeholder preserved.
 */

const PROTECTED_BLOCK = /<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const PLACEHOLDER = /<(style|script)\s+data-nx-keep=["']?(\d+)["']?\s*>\s*<\/\1\s*>/gi;

export interface ProtectedHtml {
  /** The document with each protected block replaced by its placeholder. */
  readonly text: string;
  /** The original blocks, in placeholder index order. */
  readonly blocks: readonly string[];
}

export function protectHtml(html: string): ProtectedHtml {
  const blocks: string[] = [];
  const text = html.replace(PROTECTED_BLOCK, (block: string, tag: string) => {
    blocks.push(block);
    return `<${tag} data-nx-keep="${blocks.length - 1}"></${tag}>`;
  });
  return { text, blocks };
}

/**
 * Put the original blocks back. NULL when the translation did not return every
 * placeholder exactly once: saving a description whose CSS silently vanished
 * would be worse than refusing the translation.
 */
export function restoreHtml(translated: string, blocks: readonly string[]): string | null {
  const seen = new Set<number>();
  let unknown = false;
  const restored = translated.replace(PLACEHOLDER, (placeholder: string, _tag: string, index: string) => {
    const position = Number(index);
    const block = blocks[position];
    if (block === undefined || seen.has(position)) {
      unknown = true;
      return placeholder;
    }
    seen.add(position);
    return block;
  });
  return unknown || seen.size !== blocks.length ? null : restored;
}

/** Point the document's own `<html lang>` at the language it is now written in. */
export function withHtmlLang(html: string, lang: string): string {
  return html.replace(/(<html\b[^>]*?\blang=)(["'])[^"']*\2/i, `$1$2${lang}$2`);
}
