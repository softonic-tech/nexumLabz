"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { Vial } from "@/components/home/vial";
import {
  categoryName,
  mediaAlt,
  primaryMedia,
  productName,
  productPrice,
} from "@/lib/catalog/view";

const TONES = ["clear", "amber", "copper"] as const;

interface BestSellersCarouselProps {
  products: readonly PublicProduct[];
  badgeLabel: string;
  viewDetailsLabel: string;
  /**
   * Accessible names for the two scroll buttons.
   *
   * TRANSLATED PROPS, not literals. The buttons carry no visible text — they are
   * chevron SVGs — so the `aria-label` IS their name, and a hardcoded
   * "Previous"/"Next" is untranslated UI that only screen-reader users hear.
   * They arrive as props for the same reason `badgeLabel` does: this is a client
   * component rendered by a server page that already holds the translator.
   */
  previousLabel: string;
  nextLabel: string;
  /** Active locale; drives every name and the price format. From the server page. */
  locale: Locale;
}

export function BestSellersCarousel({
  products,
  badgeLabel,
  viewDetailsLabel,
  previousLabel,
  nextLabel,
  locale,
}: BestSellersCarouselProps) {
  const vpRef = useRef<HTMLDivElement>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const vp = vpRef.current;
    const prev = prevRef.current;
    const next = nextRef.current;
    if (!vp || !prev || !next) return;

    const getStep = () => {
      const card = vp.querySelector<HTMLElement>(".pcard");
      return card ? card.offsetWidth + 18 : 320;
    };

    const update = () => {
      const max = vp.scrollWidth - vp.clientWidth - 2;
      prev.disabled = vp.scrollLeft <= 2;
      next.disabled = vp.scrollLeft >= max;
    };

    const onPrev = () => vp.scrollBy({ left: -getStep() * 1.5, behavior: "smooth" });
    const onNext = () => vp.scrollBy({ left: getStep() * 1.5, behavior: "smooth" });

    prev.addEventListener("click", onPrev);
    next.addEventListener("click", onNext);
    vp.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();

    return () => {
      prev.removeEventListener("click", onPrev);
      next.removeEventListener("click", onNext);
      vp.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div className="carousel">
      <div className="carousel__viewport" ref={vpRef}>
        <div className="carousel__track">
          {products.map((product, i) => {
            const name = productName(product, locale);
            const image = primaryMedia(product);
            const category = product.categories.at(0);
            const price = productPrice(product, locale);
            const tone = TONES[i % 3] ?? "clear";
            return (
              <article key={product.id} className="pcard">
                <div className="pcard__media">
                  <span className="pcard__badge">{badgeLabel}</span>
                  {image ? (
                    <Image
                      src={image.url}
                      alt={mediaAlt(image, locale, name)}
                      fill
                      className="object-cover"
                      sizes="(max-width: 640px) 80vw, 296px"
                    />
                  ) : (
                    <Vial tone={tone} />
                  )}
                </div>
                <div className="pcard__body">
                  <span className="pcard__name">{name}</span>
                  {category && (
                    <span className="pcard__meta">{categoryName(category, locale)}</span>
                  )}
                  <div className="pcard__foot">
                    <span className="pcard__price">{price ?? "—"}</span>
                    <Link href={`/products/${product.slug}`} className="pcard__link">
                      {viewDetailsLabel}
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
      <div className="carousel__nav" style={{ marginTop: "16px" }}>
        <button ref={prevRef} className="cbtn" aria-label={previousLabel}>
          <svg viewBox="0 0 24 24" fill="none">
            <path
              d="M15 6l-6 6 6 6"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button ref={nextRef} className="cbtn" aria-label={nextLabel}>
          <svg viewBox="0 0 24 24" fill="none">
            <path
              d="M9 6l6 6-6 6"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
