import { allocate, multiply, toMinor, type Minor } from "@nexum/money";

/**
 * Pro-rates ONE pack's flat price across its real component lines.
 *
 * ONE FUNCTION, used identically by the cart's live re-pricing (`present()`)
 * and by order creation (`OrdersService.createFromCart()`) — the same
 * reasoning `resolveUnitPrice` is shared between the cart and the checkout
 * charge: "which price applies" must never be computed two different ways
 * that could disagree.
 *
 * ALLOCATES AT THE SINGLE-PACK BASIS, NOT `packPriceGross * quantity`, and
 * that is the whole point: `allocate()` already guarantees its shares sum
 * EXACTLY to the amount given it, so allocating one pack's worth gives every
 * component an EXACT integer unit price. `cart-totals.ts`'s `calculateTotals`
 * re-derives every line's gross as `unitPriceGross * quantity` — it does not
 * accept a pre-computed total — so a line whose displayed unit price does not
 * multiply back to its own total would make the cart's subtotal disagree with
 * what the line itself shows. Allocating per pack and multiplying by
 * `packQuantity` afterwards (ordinary integer multiplication, exact) avoids
 * that outright rather than rounding around it.
 */
export interface PackComponentToAllocate {
  readonly lineId: string;
  /** This component's own live unit price, ignoring the pack — the allocation weight. */
  readonly liveUnitPrice: Minor;
}

export interface AllocatedPackComponent {
  readonly lineId: string;
  /** Exact share of ONE pack's flat price. Multiply by `packQuantity` for the line total. */
  readonly unitPriceGross: Minor;
}

export function allocatePackComponents(
  packPriceGross: Minor,
  components: readonly PackComponentToAllocate[],
): readonly AllocatedPackComponent[] {
  const ratios = components.map((component) => component.liveUnitPrice);
  const shares = allocate(packPriceGross, ratios);

  return components.map((component, index) => ({
    lineId: component.lineId,
    unitPriceGross: toMinor(shares[index] ?? 0),
  }));
}

/** `lineTotalGross = unitPriceGross * quantity`, via the same guarded `multiply()` every ordinary line uses. */
export function packLineTotal(unitPriceGross: Minor, quantity: number): Minor {
  return multiply(unitPriceGross, quantity);
}
