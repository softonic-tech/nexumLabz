import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { AddressFields } from "@nexum/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/ui/toast";
import enMessages from "../../../messages/en.json";
import { OrderShippingAddress, type OrderShippingAddressProps } from "./order-shipping-address";

const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/admin/actions", () => ({ updateOrderShippingAddressAction: vi.fn() }));

const ORDER_NUMBER = "NX-2026-000123";

/** The production order Sendcloud refused: "house number has at most 8 characters (it has 10)". */
const ADDRESS: AddressFields = {
  firstName: "Marjorie",
  lastName: "Scyllon",
  company: null,
  line1: "8 Cours de la République",
  line2: "B8",
  city: "Tremblay-en-France",
  region: null,
  postalCode: "93290",
  countryCode: "FR",
  phone: "+33 6 12 34 56 78",
};

function renderCard(props: Partial<OrderShippingAddressProps> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <ToastProvider closeLabel="Close">
        <OrderShippingAddress
          orderNumber={ORDER_NUMBER}
          address={ADDRESS}
          houseNumber="Batiment 8"
          editable
          labelFailed={false}
          {...props}
        />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  refresh.mockClear();
});

describe("OrderShippingAddress", () => {
  it("shows the house number and phone that go on the label", () => {
    renderCard();
    expect(screen.getByTestId("shipping-house-number")).toHaveTextContent("Batiment 8");
    expect(screen.getByText("+33 6 12 34 56 78")).toBeInTheDocument();
  });

  it("offers no correction once the order is not editable", () => {
    renderCard({ editable: false, labelFailed: true });
    expect(screen.queryByRole("button", { name: "Correct" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Sendcloud refused the last label/)).not.toBeInTheDocument();
  });

  it("tells staff what to do after a refused label", () => {
    renderCard({ labelFailed: true });
    expect(screen.getByText(/Correct the address, then retry the label/)).toBeInTheDocument();
  });

  it("refuses the over-long house number in the form, before any round trip", async () => {
    const onSave = vi.fn();
    renderCard({ onSave });

    await userEvent.click(screen.getByRole("button", { name: "Correct" }));
    await userEvent.click(screen.getByRole("button", { name: "Save address" }));

    expect(screen.getByText(/At most 8 characters/)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves the corrected recipient without a country, then refreshes from the API", async () => {
    const onSave = vi.fn(async () => ({ ok: true as const, data: null }));
    renderCard({ onSave });

    await userEvent.click(screen.getByRole("button", { name: "Correct" }));
    const houseNumber = screen.getByRole("textbox", { name: /House number/ });
    await userEvent.clear(houseNumber);
    await userEvent.type(houseNumber, "8");
    await userEvent.click(screen.getByRole("button", { name: "Save address" }));

    expect(onSave).toHaveBeenCalledWith(ORDER_NUMBER, {
      firstName: "Marjorie",
      lastName: "Scyllon",
      company: null,
      line1: "8 Cours de la République",
      houseNumber: "8",
      line2: "B8",
      postalCode: "93290",
      city: "Tremblay-en-France",
      region: null,
      phone: "+33 6 12 34 56 78",
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("renders OUR sentence for an API refusal and keeps the form open", async () => {
    const onSave = vi.fn(async () => ({
      ok: false as const,
      code: "CONFLICT" as const,
      reason: null,
      message: "Order NX-2026-000123 already has a parcel",
    }));
    renderCard({ houseNumber: "8", onSave });

    await userEvent.click(screen.getByRole("button", { name: "Correct" }));
    await userEvent.click(screen.getByRole("button", { name: "Save address" }));

    expect(screen.getByText(enMessages.errors.CONFLICT)).toBeInTheDocument();
    expect(screen.queryByText(/already has a parcel/)).not.toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Correct the shipping address" })).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });
});
