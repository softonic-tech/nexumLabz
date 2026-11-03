import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import esMessages from "../../messages/es.json";
import { StarRating } from "./star-rating";

describe("<StarRating />", () => {
  it("is one image named by a sentence, filled to the average", () => {
    const { container } = render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <StarRating rating={{ average: 4.9, count: 883 }} locale="es" />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("img", { name: "Valoración de 4,9 sobre 5, de 883 reseñas" })).toBeInTheDocument();
    expect(container.querySelector<HTMLElement>(".stars__fill")?.style.width).toBe("98%");
    expect(container).toHaveTextContent("(883)");
  });
});
