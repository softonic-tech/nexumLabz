import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CartProvider, useCart } from "@/components/cart-provider";
import type { Cart } from "@/lib/types";

vi.mock("@/lib/wp/cocart", () => ({
  getStoredCartKey: vi.fn(() => null),
  addItem: vi.fn(),
  getCart: vi.fn(),
  updateItem: vi.fn(),
  removeItem: vi.fn(),
}));

import * as cocart from "@/lib/wp/cocart";

const cartWith = (count: number): Cart => ({
  items: [],
  item_count: count,
  totals: { total: "0", currency_code: "USD", currency_minor_unit: 2 },
});

function CartProbe() {
  const { itemCount, add } = useCart();
  return (
    <div>
      <span data-testid="count">{itemCount}</span>
      <button onClick={() => add(5)}>add</button>
    </div>
  );
}

describe("CartProvider", () => {
  beforeEach(() => {
    vi.mocked(cocart.getStoredCartKey).mockReturnValue(null);
    vi.mocked(cocart.addItem).mockReset();
    vi.mocked(cocart.getCart).mockReset();
  });

  it("starts at zero and does not fetch when no cart key exists", () => {
    render(
      <CartProvider>
        <CartProbe />
      </CartProvider>,
    );
    expect(screen.getByTestId("count")).toHaveTextContent("0");
    expect(cocart.getCart).not.toHaveBeenCalled();
  });

  it("loads the existing cart when a key is stored", async () => {
    vi.mocked(cocart.getStoredCartKey).mockReturnValue("k");
    vi.mocked(cocart.getCart).mockResolvedValue(cartWith(3));
    render(
      <CartProvider>
        <CartProbe />
      </CartProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("3"));
  });

  it("add() updates the cart state from the CoCart response", async () => {
    vi.mocked(cocart.addItem).mockResolvedValue(cartWith(1));
    render(
      <CartProvider>
        <CartProbe />
      </CartProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "add" }));
    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("1"));
    expect(cocart.addItem).toHaveBeenCalledWith(5, 1);
  });
});
