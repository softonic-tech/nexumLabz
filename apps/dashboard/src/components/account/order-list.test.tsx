import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { OrderSummary, Paginated } from "@nexum/contracts";
import type { ApiResult } from "@/lib/api/errors";
import { OrderList } from "./order-list";
import { buildOrderSummary } from "@/lib/account/fixtures";
import esMessages from "../../../messages/es.json";
import enMessages from "../../../messages/en.json";

type OrderPage = ApiResult<Paginated<OrderSummary>>;

const okPage = (page: Paginated<OrderSummary>): OrderPage => ({
  ok: true,
  status: 200,
  data: page,
});

function renderList(
  props: {
    initialPage: Paginated<OrderSummary>;
    onLoadMore?: (cursor: string) => Promise<OrderPage>;
  },
  locale: "es" | "en" = "es",
) {
  const onLoadMore =
    props.onLoadMore ??
    vi.fn(async () => okPage({ items: [], nextCursor: null, hasMore: false }));

  return {
    onLoadMore,
    ...render(
      <NextIntlClientProvider
        locale={locale}
        messages={locale === "es" ? esMessages : enMessages}
      >
        <OrderList initialPage={props.initialPage} onLoadMore={onLoadMore} />
      </NextIntlClientProvider>,
    ),
  };
}

const onePage = (items: readonly OrderSummary[], nextCursor: string | null) => ({
  items,
  nextCursor,
  hasMore: nextCursor !== null,
});

describe("OrderList", () => {
  it("renders an empty state when the customer has no orders", () => {
    renderList({ initialPage: onePage([], null) });

    expect(screen.getByText("Aún no hay pedidos")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("renders each order with its number, status, item count and total", () => {
    renderList({ initialPage: onePage([buildOrderSummary()], null) });

    expect(screen.getByText("NX-2026-000123")).toBeInTheDocument();
    expect(screen.getByText("Entregado")).toBeInTheDocument();
    expect(screen.getByText("2 artículos")).toBeInTheDocument();
    // 12098 minor units in es-ES: "120,98 €".
    expect(screen.getByText(/120,98/)).toBeInTheDocument();
  });

  it("formats money for the active locale", () => {
    renderList({ initialPage: onePage([buildOrderSummary()], null) }, "en");

    // en-IE leads with the symbol, es-ES trails it. This is precisely the
    // defect @nexum/money was written to fix, so it is worth pinning.
    expect(screen.getByText(/€120\.98/)).toBeInTheDocument();
    expect(screen.getByText("Delivered")).toBeInTheDocument();
  });

  it("links each order to its detail page", () => {
    renderList({ initialPage: onePage([buildOrderSummary()], null) });

    expect(screen.getByRole("link", { name: /NX-2026-000123/ })).toHaveAttribute(
      "href",
      "/orders/NX-2026-000123",
    );
  });

  it("prefixes detail links with the locale when it is not the default", () => {
    renderList({ initialPage: onePage([buildOrderSummary()], null) }, "en");

    expect(screen.getByRole("link", { name: /NX-2026-000123/ })).toHaveAttribute(
      "href",
      "/en/orders/NX-2026-000123",
    );
  });

  it("hides the load-more control when there is no next cursor", () => {
    renderList({ initialPage: onePage([buildOrderSummary()], null) });

    expect(
      screen.queryByRole("button", { name: "Cargar más pedidos" }),
    ).not.toBeInTheDocument();
  });

  it("appends the next page and passes the cursor through", async () => {
    const user = userEvent.setup();
    const second = buildOrderSummary({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      orderNumber: "NX-2026-000124",
      status: "SHIPPED",
    });
    const onLoadMore = vi.fn(async () => okPage(onePage([second], null)));

    renderList({
      initialPage: onePage([buildOrderSummary()], "cursor-1"),
      onLoadMore,
    });

    await user.click(screen.getByRole("button", { name: "Cargar más pedidos" }));

    await waitFor(() => {
      expect(screen.getByText("NX-2026-000124")).toBeInTheDocument();
    });
    // The first page must still be on screen — this is an append, not a replace.
    expect(screen.getByText("NX-2026-000123")).toBeInTheDocument();
    expect(onLoadMore).toHaveBeenCalledWith("cursor-1");
    expect(
      screen.queryByRole("button", { name: "Cargar más pedidos" }),
    ).not.toBeInTheDocument();
  });

  it("keeps already-loaded orders on screen when the next page fails", async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn(
      async (): Promise<OrderPage> => ({
        ok: false,
        status: 500,
        error: {
          code: "INTERNAL_ERROR",
          message: "Upstream unavailable",
          fields: null,
          reason: null,
          requestId: "req_xyz",
        },
      }),
    );

    renderList({
      initialPage: onePage([buildOrderSummary()], "cursor-1"),
      onLoadMore,
    });

    await user.click(screen.getByRole("button", { name: "Cargar más pedidos" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(screen.getByText("NX-2026-000123")).toBeInTheDocument();
    expect(screen.getByText(/req_xyz/)).toBeInTheDocument();
  });

  it("shows the sign-in wording rather than a raw API message on a 401", async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn(
      async (): Promise<OrderPage> => ({
        ok: false,
        status: 401,
        error: {
          code: "UNAUTHENTICATED",
          message: "missing bearer token",
          fields: null,
          reason: null,
          requestId: "req_401",
        },
      }),
    );

    renderList({
      initialPage: onePage([buildOrderSummary()], "cursor-1"),
      onLoadMore,
    });

    await user.click(screen.getByRole("button", { name: "Cargar más pedidos" }));

    await waitFor(() => {
      expect(screen.getByText("Tu sesión ha caducado")).toBeInTheDocument();
    });
    // The API's developer-facing message must not reach the customer.
    expect(screen.queryByText("missing bearer token")).not.toBeInTheDocument();
  });

  it("does not fire a second request while one is already in flight", async () => {
    const user = userEvent.setup();
    // The gate is created BEFORE the mock and `release` starts as a real
    // function, so its type stays callable. Assigning to a `| null` variable
    // from inside a promise executor leaves TypeScript believing it is still
    // null at every later read — control-flow analysis cannot see into the
    // callback.
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = () => resolve();
    });
    const onLoadMore = vi.fn(async (): Promise<OrderPage> => {
      await gate;
      return okPage(onePage([], null));
    });

    renderList({
      initialPage: onePage([buildOrderSummary()], "cursor-1"),
      onLoadMore,
    });

    await user.click(screen.getByRole("button", { name: "Cargar más pedidos" }));

    // The button is replaced by the skeleton while loading, so a second click
    // is impossible through the UI — assert the guard, not just its absence.
    await waitFor(() => {
      expect(screen.getByRole("status")).toBeInTheDocument();
    });
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    // Settle in-flight work inside act(), so the state update is flushed before
    // teardown. Letting it resolve afterwards produces the "not wrapped in
    // act(...)" warning — noise that trains reviewers to ignore real signal.
    await act(async () => {
      release();
    });
  });
});
