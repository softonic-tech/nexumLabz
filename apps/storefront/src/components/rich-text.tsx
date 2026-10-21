import { sanitizeRichText } from "@nexum/rich-text";

// SANITISED, INLINE rich text — the BLOG's body. (Product descriptions are
// full HTML in a sandboxed frame instead; see <ProductDescription>.)

/**
 * The operator-authored product description.
 *
 * IT IS SANITISED HERE EVEN THOUGH THE API SANITISES ON WRITE. The two are not
 * alternatives: the write-side pass in `ProductsService` is the authoritative
 * one, but it is not the only way a row reaches this column — the admin bulk
 * import writes through a different service, a migration or a console session
 * writes through none at all, and any of those is an admin-authenticated stored
 * XSS if the render side trusts the field. `sanitizeRichText` is idempotent, so
 * paying for it twice costs one parse of already-clean markup and nothing else.
 *
 * A SERVER COMPONENT, deliberately: the sanitiser (and its parser) stays out of
 * the browser bundle entirely, and the markup a crawler sees is the markup a
 * shopper sees.
 *
 * TWO RENDERING PATHS, because the column holds both shapes. Descriptions
 * written before an admin had a rich-text editor are PLAIN TEXT whose newlines
 * are its only structure; running them through `dangerouslySetInnerHTML` would
 * collapse every line break and silently reflow copy that has been correct for
 * months. So text that contains no tag at all is rendered as a text node under
 * `whitespace-pre-line`, exactly as this page always did — and never reaches
 * `dangerouslySetInnerHTML`.
 */
interface RichTextProps {
  /** Raw `translations[].description` for the active locale. Untrusted. */
  readonly description: string;
}

/**
 * Does this string contain anything a browser would parse as a tag?
 *
 * Deliberately loose — it decides which of the two paths above to take, not what
 * is safe. Anything that matches goes through the sanitiser; anything that does
 * not cannot produce an element no matter how it is escaped. `<!` and `</` are
 * included because a comment or a stray closing tag is still markup, and a
 * document that opens with one is not plain text.
 */
const CONTAINS_MARKUP = /<[a-z!/][^>]*>/i;

export function RichText({ description }: RichTextProps) {
  if (!CONTAINS_MARKUP.test(description)) {
    return <div className="mt-4 whitespace-pre-line text-muted">{description}</div>;
  }

  const html = sanitizeRichText(description);

  // A description made ENTIRELY of disallowed markup (a pasted `<script>`, an
  // embedded video) sanitises to nothing. Rendering the empty div would leave a
  // heading standing over blank space; rendering nothing is honest.
  if (html.trim().length === 0) return null;

  return (
    // `.rich-text` is the scoped typographic treatment in globals.css. It is a
    // class rather than utility classes because the elements it styles are
    // produced by the sanitiser, not by JSX, so there is nowhere to hang a
    // `className` on them.
    <div className="rich-text mt-4" dangerouslySetInnerHTML={{ __html: html }} />
  );
}
