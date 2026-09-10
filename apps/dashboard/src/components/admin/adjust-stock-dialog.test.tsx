import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";

import esMessages from "../../../messages/es.json";

const { adjustInventoryAction } = vi.hoisted(() => ({
  adjustInventoryAction: vi.fn(),
}));
vi.mock("@/lib/admin/actions", () => ({ adjustInventoryAction }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const { AdjustStockDialog } = await import("./adjust-stock-dialog");

const form = esMessages.admin.productForm;

function renderDialog(onHand = 29) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <AdjustStockDialog
        variantId="11111111-1111-4111-8111-111111111111"
        sku="NX-BPC-10"
        onHand={onHand}
        reserved={4}
      />
    </NextIntlClientProvider>,
  );
}

// Braced, because a hook that RETURNS a value has that value treated as a
// teardown callback — the trap this repo documents at length.
beforeEach(() => {
  adjustInventoryAction.mockReset();
  adjustInventoryAction.mockResolvedValue({ ok: true, data: null });
});

describe("<AdjustStockDialog />", () => {
  it("turns the count an operator typed into the delta the ledger takes", async () => {
    // Counting a shelf produces "there are 37", never "add 8". The conversion is
    // the whole reason this dialog exists rather than a raw delta box.
    const user = userEvent.setup();
    renderDialog(29);

    await user.click(screen.getByRole("button", { name: form.stock.adjust }));
    const target = screen.getByLabelText(form.stock.targetLabel);
    await user.clear(target);
    await user.type(target, "37");
    await user.click(screen.getByRole("button", { name: form.stock.confirm }));

    expect(adjustInventoryAction).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      { delta: 8, reason: "STOCK_COUNT" },
    );
  });

  it("counts down as readily as up", async () => {
    const user = userEvent.setup();
    renderDialog(29);

    await user.click(screen.getByRole("button", { name: form.stock.adjust }));
    const target = screen.getByLabelText(form.stock.targetLabel);
    await user.clear(target);
    await user.type(target, "20");
    await user.click(screen.getByRole("button", { name: form.stock.confirm }));

    expect(adjustInventoryAction).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ delta: -9 }),
    );
  });

  it("will not send an adjustment that changes nothing", async () => {
    // `adjustInventoryRequestSchema` refuses a zero delta, and an operator who
    // changed nothing should meet a disabled button rather than a validation
    // error explaining what they did not do.
    const user = userEvent.setup();
    renderDialog(29);

    await user.click(screen.getByRole("button", { name: form.stock.adjust }));

    expect(screen.getByRole("button", { name: form.stock.confirm })).toBeDisabled();
    expect(screen.getByText(form.stock.unchanged)).toBeInTheDocument();
    expect(adjustInventoryAction).not.toHaveBeenCalled();
  });

  it("writes the reason as a stable token, never as the operator's UI language", async () => {
    // The ledger is append-only and an auditor reads it back later. Storing
    // "Recuento físico" would make the record depend on which language the
    // browser happened to be in when the count was taken.
    const user = userEvent.setup();
    renderDialog(29);

    await user.click(screen.getByRole("button", { name: form.stock.adjust }));
    const target = screen.getByLabelText(form.stock.targetLabel);
    await user.clear(target);
    await user.type(target, "30");
    await user.type(screen.getByLabelText(form.stock.noteLabel), "contados en estante");
    await user.click(screen.getByRole("button", { name: form.stock.confirm }));

    expect(adjustInventoryAction).toHaveBeenCalledWith(
      expect.any(String),
      { delta: 1, reason: "STOCK_COUNT: contados en estante" },
    );
  });

  it("says so when the adjustment is refused, rather than closing as if it worked", async () => {
    adjustInventoryAction.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      reason: null,
      message: "stale",
    });
    const user = userEvent.setup();
    renderDialog(29);

    await user.click(screen.getByRole("button", { name: form.stock.adjust }));
    const target = screen.getByLabelText(form.stock.targetLabel);
    await user.clear(target);
    await user.type(target, "37");
    await user.click(screen.getByRole("button", { name: form.stock.confirm }));

    expect(await screen.findByText(form.stock.failed)).toBeInTheDocument();
  });
});
