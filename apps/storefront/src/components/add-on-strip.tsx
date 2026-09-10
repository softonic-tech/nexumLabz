import type { Locale, PublicProduct } from "@nexum/contracts";
import { AddOnCard } from "@/components/add-on-card";

/**
 * The add-on strip on a product page.
 *
 * WHAT AN ADD-ON IS. A product with `listed: false` — absent from `/products`,
 * reachable by slug, and offered HERE, beside the thing it accompanies. It is
 * the only place most shoppers will ever meet it, which is why the card below
 * carries a real variant picker rather than a default.
 *
 * A SERVER COMPONENT that renders client cards. The section, its heading and
 * the order of the list are static markup and have no business crossing the
 * boundary; only the per-card variant choice does.
 *
 * ITS COPY ARRIVES AS PROPS rather than through `useTranslations`, because the
 * page has already resolved the `product` namespace on the server and a second
 * resolution here would be a second chance to render a different locale than
 * the heading above it.
 */
interface AddOnStripProps {
  /** Already filtered and capped by `fetchAddOns`. Empty renders nothing. */
  readonly addOns: readonly PublicProduct[];
  readonly locale: Locale;
  readonly heading: string;
  readonly intro: string;
}

/**
 * The id the section is labelled by. A constant, not a generated value: exactly
 * one strip exists per page, and a stable id keeps the server and client markup
 * identical.
 */
const HEADING_ID = "add-on-strip-heading";

export function AddOnStrip({ addOns, locale, heading, intro }: AddOnStripProps) {
  // Nothing to offer is not an empty state — an empty box with a heading over
  // it reads as a failure on a page that is otherwise complete.
  if (addOns.length === 0) return null;

  return (
    <section aria-labelledby={HEADING_ID} className="mt-16 border-t border-line pt-10">
      <h2 id={HEADING_ID} className="text-sm font-medium uppercase tracking-widest text-muted2">
        {heading}
      </h2>
      <p className="mt-2 max-w-2xl text-sm text-muted">{intro}</p>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {addOns.map((product) => (
          <AddOnCard key={product.id} product={product} locale={locale} />
        ))}
      </ul>
    </section>
  );
}
