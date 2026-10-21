import { descriptionPlainText } from "@nexum/rich-text";

import { ProductDescriptionFrame } from "@/components/product-description-frame";

interface ProductDescriptionProps {
  readonly description: string;
  readonly locale: string;
}

const CONTAINS_MARKUP = /<[a-z!/][^>]*>/i;

/**
 * A product's long description.
 *
 * Plain text renders as text, in a readable column. Anything with markup is
 * FULL HTML authored by staff — layouts, styles, video, GIFs, scripts — and is
 * rendered unsanitised inside a sandboxed frame (`ProductDescriptionFrame`),
 * which isolates it from the shop entirely. A server-rendered plain-text copy
 * sits beside it, visually hidden, so search engines index the words (the
 * frame's own content is fetched inconsistently by crawlers); it is
 * `aria-hidden` because assistive tech reads the frame itself.
 */
export function ProductDescription({ description, locale }: ProductDescriptionProps) {
  if (!CONTAINS_MARKUP.test(description)) {
    return <div className="mt-4 max-w-3xl whitespace-pre-line text-muted">{description}</div>;
  }

  const plain = descriptionPlainText(description);

  return (
    <>
      <ProductDescriptionFrame html={description} lang={locale} />
      {plain.length > 0 && (
        <div className="sr-only" aria-hidden="true">
          {plain}
        </div>
      )}
    </>
  );
}
