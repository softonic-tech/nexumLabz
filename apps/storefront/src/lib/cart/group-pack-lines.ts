import type { CartItem } from "@nexum/contracts";
import { add, type Minor } from "@nexum/money";

/**
 * Cart lines, grouped by `packInstanceId`.
 *
 * Every component line of one "add pack to cart" event shares the same
 * `packInstanceId` (`cartItemSchema`'s own doc comment). This turns the flat
 * `Cart.items` array into a display-ready shape: a standalone line unchanged,
 * or one PACK GROUP per instance carrying its member lines and their summed
 * `lineTotalGross` — the exact split a drawer or a full cart page needs to
 * render one "remove pack" action instead of N independent ones.
 *
 * ORIGINAL ORDER, FIRST APPEARANCE. A group is emitted at the position its
 * FIRST line appears at, and a later line for an already-seen instance is
 * folded into that group rather than starting a second one — so a caller does
 * not have to assume the API always returns a pack's lines contiguously.
 */
export type CartRow =
  | { readonly kind: "item"; readonly item: CartItem }
  | {
      readonly kind: "pack";
      readonly packInstanceId: string;
      readonly packProductId: string;
      readonly items: readonly CartItem[];
      readonly lineTotalGross: Minor;
    };

export function groupCartItems(items: readonly CartItem[]): readonly CartRow[] {
  const rows: CartRow[] = [];
  const groupIndexByInstance = new Map<string, number>();

  for (const item of items) {
    if (item.packInstanceId === null || item.packProductId === null) {
      rows.push({ kind: "item", item });
      continue;
    }

    const existingIndex = groupIndexByInstance.get(item.packInstanceId);
    if (existingIndex === undefined) {
      groupIndexByInstance.set(item.packInstanceId, rows.length);
      rows.push({
        kind: "pack",
        packInstanceId: item.packInstanceId,
        packProductId: item.packProductId,
        items: [item],
        lineTotalGross: item.lineTotalGross,
      });
      continue;
    }

    const existing = rows[existingIndex];
    if (existing === undefined || existing.kind !== "pack") continue;
    rows[existingIndex] = {
      ...existing,
      items: [...existing.items, item],
      lineTotalGross: add(existing.lineTotalGross, item.lineTotalGross),
    };
  }

  return rows;
}
