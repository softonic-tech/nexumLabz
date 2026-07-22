import { describe, expect, it } from "vitest";

import { MessageCatalogError, loadMessages, messageCatalogSchema } from "./messages";

/**
 * Same contract as the storefront's `src/i18n/messages.test.ts`, against this
 * app's own catalogs. The dashboard is where an account holder reads their
 * order history and an admin reads the store's numbers; a message key silently
 * resolving to `undefined` there is a blank field next to money.
 */

function leafPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  if (Array.isArray(value)) return [`${prefix}[]`];

  return Object.entries(value).flatMap(([key, child]) =>
    leafPaths(child, prefix === "" ? key : `${prefix}.${key}`),
  );
}

describe("loadMessages", () => {
  it("returns a catalog for every routed locale", () => {
    expect(Object.keys(loadMessages("es")).length).toBeGreaterThan(0);
    expect(Object.keys(loadMessages("en")).length).toBeGreaterThan(0);
  });

  it("returns the SAME object on repeated calls, not a rebuilt copy", () => {
    expect(loadMessages("es")).toBe(loadMessages("es"));
  });

  it("keeps the two locales at key parity", () => {
    const spanish = leafPaths(loadMessages("es")).sort();
    const english = leafPaths(loadMessages("en")).sort();

    expect(english).toEqual(spanish);
  });
});

describe("messageCatalogSchema", () => {
  it("accepts strings, nested namespaces and arrays of entries", () => {
    expect(
      messageCatalogSchema.safeParse({
        account: { orders: { title: "Pedidos" } },
        statuses: ["PAID", "SHIPPED"],
      }).success,
    ).toBe(true);
  });

  it("rejects a numeric leaf", () => {
    expect(messageCatalogSchema.safeParse({ orders: { total: 42 } }).success).toBe(false);
  });

  it("rejects a catalog that is not an object at all", () => {
    expect(messageCatalogSchema.safeParse("es").success).toBe(false);
  });
});

describe("MessageCatalogError", () => {
  it("names the locale and the deepest failing path", () => {
    const parsed = messageCatalogSchema.safeParse({ orders: { total: 42 } });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const error = new MessageCatalogError("en", parsed.error.issues);

    expect(error).toBeInstanceOf(Error);
    expect(error.locale).toBe("en");
    expect(error.message).toContain("orders.total");
  });
});
