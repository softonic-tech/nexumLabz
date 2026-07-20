"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { Vial } from "@/components/home/vial";
import type { Product } from "@/lib/types";

const TONES = ["clear", "amber", "copper"] as const;

/** Distance from the rail centre (px) at which a card is fully un-zoomed. */
const FALLOFF = 270;

interface VialRailProps {
  products: Product[];
}

export function VialRail({ products }: VialRailProps) {
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const cards = Array.from(rail.querySelectorAll<HTMLElement>(".vcard"));
    let frame = 0;

    const tick = () => {
      const rail_ = rail.getBoundingClientRect();
      const centre = rail_.left + rail_.width / 2;
      const focus = cards.map((card) => {
        const box = card.getBoundingClientRect();
        const distance = Math.abs(box.left + box.width / 2 - centre);
        const t = Math.max(0, 1 - distance / FALLOFF);
        // squared falloff: keeps the zoom concentrated on the centre card
        return t * t;
      });
      focus.forEach((value, i) => {
        cards[i].style.setProperty("--focus", value.toFixed(3));
        cards[i].style.zIndex = value > 0.5 ? "2" : "1";
      });
      frame = requestAnimationFrame(tick);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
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
      cards.forEach((card) => {
        card.style.removeProperty("--focus");
        card.style.removeProperty("z-index");
      });
    };
  }, [products]);

  return (
    <div className="vrail" ref={railRef}>
      <div className="vrail__track">
        {[...products, ...products].map((product, i) => (
          <Link
            key={`${product.id}-${i}`}
            href={`/products/${product.slug}`}
            className="vcard"
            aria-label={product.name}
          >
            <span className="vcard__img">
              {product.images[0] ? (
                <Image
                  src={product.images[0].src}
                  alt={product.images[0].alt || product.name}
                  fill
                  sizes="240px"
                  className="object-cover"
                />
              ) : (
                <Vial tone={TONES[i % 3]} />
              )}
            </span>
            <span className="vcard__scrim" aria-hidden="true" />
            {product.categories[0] && (
              <span className="vcard__tag">{product.categories[0].name}</span>
            )}
            <span className="vcard__name">{product.name}</span>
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
        ))}
      </div>
    </div>
  );
}
