"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { formatPrice } from "@/lib/pricing";
import { Vial } from "@/components/home/vial";
import type { Product } from "@/lib/types";

const TONES = ["clear", "amber", "copper"] as const;

interface BestSellersCarouselProps {
  products: Product[];
  badgeLabel: string;
  viewDetailsLabel: string;
  /** Active locale; drives price formatting. Passed from the server page. */
  locale: string;
}

export function BestSellersCarousel({
  products,
  badgeLabel,
  viewDetailsLabel,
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
            const image = product.images[0];
            const category = product.categories[0];
            const price = formatPrice(product.prices, locale);
            const tone = TONES[i % 3];
            return (
              <article key={product.id} className="pcard">
                <div className="pcard__media">
                  <span className="pcard__badge">{badgeLabel}</span>
                  {image ? (
                    <Image
                      src={image.src}
                      alt={image.alt || product.name}
                      fill
                      className="object-cover"
                      sizes="(max-width: 640px) 80vw, 296px"
                    />
                  ) : (
                    <Vial tone={tone} />
                  )}
                </div>
                <div className="pcard__body">
                  <span className="pcard__name">{product.name}</span>
                  {category && <span className="pcard__meta">{category.name}</span>}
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
        <button ref={prevRef} className="cbtn" aria-label="Previous">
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
        <button ref={nextRef} className="cbtn" aria-label="Next">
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
