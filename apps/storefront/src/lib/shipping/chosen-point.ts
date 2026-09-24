import { z } from "zod";
import type { ServicePoint } from "@nexum/contracts";

/**
 * Hand the chosen pickup point from the checkout form to the processing page,
 * across the round trip through the payment provider.
 *
 * WHY THE BROWSER AND NOT THE API: the processing page's only source is the
 * PUBLIC payment-status endpoint, which is keyed by a sequential order number
 * and deliberately returns no PII (`payments.controller.ts`). Adding the point
 * there would publish every pickup order's collection address to anyone who
 * counts. The browser that chose the point already knows it, so it keeps it —
 * in `sessionStorage`, scoped to this tab and to THIS order number.
 *
 * Best effort by design: storage can be disabled, full or wiped, and every
 * failure here just means the processing page shows no point — never a crash.
 */

const STORAGE_KEY = "nexum.checkout.servicePoint";

const storedPointSchema = z
  .object({
    orderNumber: z.string().min(1).max(64),
    name: z.string().min(1).max(120),
    address: z.string().min(1).max(255),
  })
  .strict();

export interface ChosenServicePoint {
  readonly name: string;
  readonly address: string;
}

/** "CALLE MAYOR 1, 50002 ZARAGOZA" — the same one-line shape the order snapshot keeps. */
export function servicePointAddressLine(
  point: Pick<ServicePoint, "street" | "houseNumber" | "postalCode" | "city">,
): string {
  const street = [point.street, point.houseNumber].map((part) => part.trim()).filter((part) => part !== "").join(" ");
  const locality = [point.postalCode, point.city].map((part) => part.trim()).filter((part) => part !== "").join(" ");
  return [street, locality].filter((part) => part !== "").join(", ");
}

export function rememberChosenServicePoint(orderNumber: string, point: ServicePoint): void {
  const record = storedPointSchema.safeParse({
    orderNumber,
    name: point.name,
    address: servicePointAddressLine(point),
  });
  if (!record.success) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(record.data));
  } catch {
    // Storage disabled or full: the processing page simply shows no point.
  }
}

/** The point chosen for THIS order in this tab, or null. Never another order's. */
export function readChosenServicePoint(orderNumber: string): ChosenServicePoint | null {
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = storedPointSchema.safeParse(value);
  if (!parsed.success || parsed.data.orderNumber !== orderNumber) return null;
  return { name: parsed.data.name, address: parsed.data.address };
}
