import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CurrencyCode, OrderStatus } from "@nexum/contracts";
import { OrderStatusControl } from "./order-status-control";
import { RefundForm } from "./refund-form";
import { DeleteProductButton } from "./delete-product-button";
import { ConfirmActionError } from "./type-to-confirm-button";
import { ProviderSyncBadge } from "./provider-sync-badge";
import type { ProductSyncStatus } from "@/lib/admin/provider-sync";

const EUR = "EUR" as CurrencyCode;

describe("<OrderStatusControl />", () => {
  it("offers only operator-assignable, legal transitions", () => {
    render(<OrderStatusControl current="PAID" onTransition={async () => {}} />);

    const options = screen
      .getAllByRole("option")
      .map((option) => (option as HTMLOptionElement).value)
      .filter((value) => value !== "");

    // From PAID the state machine also permits REFUNDED and PARTIALLY_REFUNDED,
    // but those are derived from the refund ledger — an operator must not be
    // able to mark an order refunded without any money moving.
    expect(options).toEqual(["FULFILLING", "CANCELLED"]);
  });

  it("never offers PAID from any status", () => {
    // PAID is set only by a signature-verified provider webhook. A clickable PAID
    // would make "did the money arrive" forgeable by anyone with a staff session.
    for (const status of [
      "PENDING",
      "AWAITING_PAYMENT",
      "PAID",
      "FULFILLING",
      "SHIPPED",
      "DELIVERED",
    ] as OrderStatus[]) {
      const { unmount } = render(
        <OrderStatusControl current={status} onTransition={async () => {}} />,
      );

      const values = screen
        .queryAllByRole("option")
        .map((option) => (option as HTMLOptionElement).value);
      expect(values).not.toContain("PAID");
      unmount();
    }
  });

  it("renders no control at all from a terminal status", () => {
    render(<OrderStatusControl current="REFUNDED" onTransition={async () => {}} />);

    // Hidden, not disabled: a greyed-out dropdown invites the operator to hunt
    // for a permission that does not exist.
    expect(screen.getByTestId("no-transitions")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("submits the chosen status with a trimmed internal note", async () => {
    const user = userEvent.setup();
    const onTransition =
      vi.fn<(status: OrderStatus, note: string | undefined) => Promise<void>>(
        async () => {},
      );

    render(<OrderStatusControl current="PAID" onTransition={onTransition} />);

    await user.selectOptions(screen.getByLabelText("Change status"), "FULFILLING");
    await user.type(screen.getByLabelText("Internal note (optional)"), "  picking  ");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(onTransition).toHaveBeenCalledWith("FULFILLING", "picking"));
  });

  it("sends undefined rather than an empty note", async () => {
    const user = userEvent.setup();
    const onTransition =
      vi.fn<(status: OrderStatus, note: string | undefined) => Promise<void>>(
        async () => {},
      );

    render(<OrderStatusControl current="PAID" onTransition={onTransition} />);

    await user.selectOptions(screen.getByLabelText("Change status"), "FULFILLING");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() =>
      expect(onTransition).toHaveBeenCalledWith("FULFILLING", undefined),
    );
  });

  it("surfaces the API's rejection reason", async () => {
    const user = userEvent.setup();

    render(
      <OrderStatusControl
        current="PAID"
        onTransition={async () => {
          throw new Error("Illegal order status transition PAID -> DELIVERED");
        }}
      />,
    );

    await user.selectOptions(screen.getByLabelText("Change status"), "FULFILLING");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    // The server is the enforcement point and can still refuse — a concurrent
    // edit may have moved the order since this page rendered.
    expect(await screen.findByRole("alert")).toHaveTextContent("Illegal order status");
  });
});

describe("<RefundForm />", () => {
  it("omits the amount for a full refund", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(body: unknown, key: string) => Promise<void>>(async () => {});

    render(
      <RefundForm
        currency={EUR}
        locale="es"
        remainingRefundable={10_000}
        onSubmit={onSubmit}
        generateKey={() => "key-1"}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Record refund" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // Absent means "the full remaining balance, resolved server-side". Sending
    // an explicit 0 or null would mean something else entirely.
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("amount");
  });

  it("converts a partial refund amount to integer minor units", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(body: unknown, key: string) => Promise<void>>(async () => {});

    render(
      <RefundForm
        currency={EUR}
        locale="es"
        remainingRefundable={10_000}
        onSubmit={onSubmit}
        generateKey={() => "key-1"}
      />,
    );

    await user.type(screen.getByLabelText("Amount (EUR)"), "25.50");
    await user.click(screen.getByRole("button", { name: "Record refund" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ amount: 2550 });
  });

  it("refuses an amount above the refundable balance", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(body: unknown, key: string) => Promise<void>>(async () => {});

    render(
      <RefundForm
        currency={EUR}
        locale="es"
        remainingRefundable={5_000}
        onSubmit={onSubmit}
        generateKey={() => "key-1"}
      />,
    );

    await user.type(screen.getByLabelText("Amount (EUR)"), "75.00");
    await user.click(screen.getByRole("button", { name: "Record refund" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(/still refundable/i);
  });

  it("reuses the idempotency key across a retry of the same attempt", async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const onSubmit = vi.fn<(body: unknown, key: string) => Promise<void>>(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error("Network timeout");
      }
    });

    let counter = 0;
    render(
      <RefundForm
        currency={EUR}
        locale="es"
        remainingRefundable={10_000}
        onSubmit={onSubmit}
        generateKey={() => `key-${(counter += 1)}`}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Record refund" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Record refund" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));

    // THE point of the key: if the first request actually reached the API and
    // only the response was lost, the retry must replay it rather than issue a
    // second refund. A fresh key per click would make each retry a new
    // money-creating request.
    expect(onSubmit.mock.calls[0]?.[1]).toBe(onSubmit.mock.calls[1]?.[1]);
  });

  it("rotates the idempotency key after a success", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(body: unknown, key: string) => Promise<void>>(async () => {});

    let counter = 0;
    render(
      <RefundForm
        currency={EUR}
        locale="es"
        remainingRefundable={10_000}
        onSubmit={onSubmit}
        generateKey={() => `key-${(counter += 1)}`}
      />,
    );

    await user.type(screen.getByLabelText("Amount (EUR)"), "10.00");
    await user.click(screen.getByRole("button", { name: "Record refund" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));

    await user.type(screen.getByLabelText("Amount (EUR)"), "15.00");
    await user.click(screen.getByRole("button", { name: "Record refund" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));

    // A second partial refund is a genuinely DIFFERENT operation. Holding the
    // key across a success would make it replay the first response and move no
    // money at all.
    expect(onSubmit.mock.calls[0]?.[1]).not.toBe(onSubmit.mock.calls[1]?.[1]);
  });

  it("disables the control when nothing is refundable", () => {
    render(
      <RefundForm
        currency={EUR}
        locale="es"
        remainingRefundable={0}
        onSubmit={async () => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "Record refund" })).toBeDisabled();
  });
});

describe("<DeleteProductButton />", () => {
  it("requires the slug to be typed before deleting", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn<() => Promise<void>>(async () => {});

    render(<DeleteProductButton productSlug="bpc-157" onConfirm={onConfirm} />);

    await user.click(screen.getByRole("button", { name: "Delete product" }));

    const confirm = screen.getByRole("button", { name: "Delete product" });
    expect(confirm).toBeDisabled();

    // The safety property: typing the slug forces the operator to read WHICH
    // product they are on. The likeliest mistake is the right-looking row on the
    // wrong page, and an OK/Cancel dialog is dismissed by muscle memory.
    await user.type(screen.getByLabelText(/Type/), "wrong-slug");
    expect(screen.getByRole("button", { name: "Delete product" })).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("deletes once the slug matches", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn<() => Promise<void>>(async () => {});

    render(<DeleteProductButton productSlug="bpc-157" onConfirm={onConfirm} />);

    await user.click(screen.getByRole("button", { name: "Delete product" }));
    await user.type(screen.getByLabelText(/Type/), "bpc-157");
    await user.click(screen.getByRole("button", { name: "Delete product" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
  });

  it("keeps the dialog open and does NOT leak the server's English when the delete fails", async () => {
    const user = userEvent.setup();

    render(
      <DeleteProductButton
        productSlug="bpc-157"
        onConfirm={async () => {
          // What ProductEditor actually throws: `new Error(result.message)`,
          // where `message` is documented in lib/admin/actions.ts as
          // "Server-authored English — do NOT render it to an operator".
          throw new Error("Admin role required");
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete product" }));
    await user.type(screen.getByLabelText(/Type/), "bpc-157");
    await user.click(screen.getByRole("button", { name: "Delete product" }));

    // A failed delete that closes the dialog is indistinguishable from a
    // successful one until the next page load, so the dialog stays open and an
    // alert appears...
    const alert = await screen.findByRole("alert");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // ...but it carries the caller's own copy, NOT the raw thrown message. This
    // assertion was previously inverted — it required the API's English to be
    // rendered verbatim, encoding the very rule the repo forbids.
    expect(alert).toHaveTextContent("The product was not deleted.");
    expect(alert).not.toHaveTextContent("Admin role required");
  });

  it("shows a message the caller has explicitly marked as translated", async () => {
    const user = userEvent.setup();

    render(
      <DeleteProductButton
        productSlug="bpc-157"
        onConfirm={async () => {
          throw new ConfirmActionError("Ese código ya no existe.");
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete product" }));
    await user.type(screen.getByLabelText(/Type/), "bpc-157");
    await user.click(screen.getByRole("button", { name: "Delete product" }));

    // Opting in is what distinguishes "already translated" from "server prose",
    // so a specific reason is still reachable — it just has to be declared.
    expect(await screen.findByRole("alert")).toHaveTextContent("Ese código ya no existe.");
  });

  it("says the delete is reversible, because it is", async () => {
    const user = userEvent.setup();
    render(<DeleteProductButton productSlug="bpc-157" onConfirm={async () => {}} />);

    await user.click(screen.getByRole("button", { name: "Delete product" }));

    // The API soft-deletes; orders and invoices reference products forever.
    // Copy implying permanence would send an operator asking for a restore that
    // they could have done themselves.
    expect(screen.getByRole("dialog")).toHaveTextContent(/restore it afterwards/i);
  });
});

describe("<ProviderSyncBadge />", () => {
  function status(overrides: Partial<ProductSyncStatus>): ProductSyncStatus {
    return {
      productId: "22222222-2222-4222-8222-222222222222",
      state: "SYNCED",
      pendingCount: 0,
      deadCount: 0,
      lastSyncedAt: null,
      lastError: null,
      ...overrides,
    };
  }

  it("shows the dead-letter count and the failure reason on a failed sync", () => {
    render(
      <ProviderSyncBadge
        status={status({ state: "FAILED", deadCount: 2, lastError: "No such price" })}
      />,
    );

    expect(screen.getByText(/Sync failed/)).toBeInTheDocument();
    expect(screen.getByText("(2)")).toBeInTheDocument();
    // An operator staring at a red badge with no reason retries blindly, which
    // is how a poison message gets replayed forty times.
    expect(screen.getByTitle("No such price")).toBeInTheDocument();
  });

  it("distinguishes 'unknown' from 'not synced'", () => {
    // Collapsing these is how a dashboard reports healthy while the DLQ fills.
    const { unmount } = render(<ProviderSyncBadge status={status({ state: "UNKNOWN" })} />);
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    unmount();

    render(<ProviderSyncBadge status={status({ state: "NEVER_SYNCED" })} />);
    expect(screen.getByText("Not synced")).toBeInTheDocument();
  });

  it("does not flag a pending sync as needing attention", () => {
    // PENDING is the normal steady state of an eventually consistent replica.
    // Flagging it trains operators to ignore the indicator entirely — which
    // then hides the FAILED case it exists for.
    render(<ProviderSyncBadge status={status({ state: "PENDING", pendingCount: 1 })} />);

    expect(screen.getByText("Syncing")).toBeInTheDocument();
    expect(screen.queryByText(/Requires attention/)).toBeNull();
  });
});
