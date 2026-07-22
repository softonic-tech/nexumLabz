"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { Vial } from "@/components/home/vial";
import { categoryName, mediaAlt, primaryMedia, productName } from "@/lib/catalog/view";

const TONES = ["clear", "amber", "copper"] as const;

/** Distance from the rail centre (px) at which a card is fully un-zoomed. */
const FALLOFF = 270;

interface VialRailProps {
  products: readonly PublicProduct[];
  /** Active locale; drives every name the rail renders. */
  locale: Locale;
}

export function VialRail({ products, locale }: VialRailProps) {
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const cards = Array.from(rail.querySelectorAll<HTMLElement>(".vcard"));
    let frame = 0;

    const tick = () => {
      const railBox = rail.getBoundingClientRect();
      const centre = railBox.left + railBox.width / 2;
      // One pass over the live nodes rather than a parallel array indexed back
      // into `cards`: an index into a second array is exactly the unchecked
      // access this app used to disable a compiler flag for.
      for (const card of cards) {
        const box = card.getBoundingClientRect();
        const distance = Math.abs(box.left + box.width / 2 - centre);
        const t = Math.max(0, 1 - distance / FALLOFF);
        // squared falloff: keeps the zoom concentrated on the centre card
        const value = t * t;
        card.style.setProperty("--focus", value.toFixed(3));
        card.style.zIndex = value > 0.5 ? "2" : "1";
      }
      frame = requestAnimationFrame(tick);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(0);
        if (entry === undefined) return;
        if (entry.isIntersecting && !frame) {
          frame = requestAnimationFrame(tick);
        } else if (!entry.isIntersecting && frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      },
      { threshold: 0 },
    );
    observer.observe(rail);

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      for (const card of cards) {
        card.style.removeProperty("--focus");
        card.style.removeProperty("z-index");
      }
    };
  }, [products]);

  return (
    <div className="vrail" ref={railRef}>
      <div className="vrail__track">
        {/* Doubled for the seamless CSS loop; the duplicate half is the same
            products, so the key carries the position as well as the id. */}
        {[...products, ...products].map((product, i) => {
          const name = productName(product, locale);
          const image = primaryMedia(product);
          const category = product.categories.at(0);
          return (
            <Link
              key={`${product.id}-${i}`}
              href={`/products/${product.slug}`}
              className="vcard"
              aria-label={name}
            >
              <span className="vcard__img">
                {image ? (
                  <Image
                    src={image.url}
                    alt={mediaAlt(image, locale, name)}
                    fill
                    sizes="240px"
                    className="object-cover"
                  />
                ) : (
                  <Vial tone={TONES[i % 3] ?? "clear"} />
                )}
              </span>
              <span className="vcard__scrim" aria-hidden="true" />
              {category && (
                <span className="vcard__tag">{categoryName(category, locale)}</span>
              )}
              <span className="vcard__name">{name}</span>
              <span className="vcard__go" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path
                    d="M5 12h14M13 6l6 6-6 6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
