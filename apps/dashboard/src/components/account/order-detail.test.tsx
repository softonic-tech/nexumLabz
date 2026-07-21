import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { OrderDetail } from "@/lib/account";
import { OrderDetailView } from "./order-detail";
import {
  buildOrder,
  buildPayment,
  buildShipment,
} from "@/lib/account/fixtures";
import esMessages from "../../../messages/es.json";

function renderDetail(detail: Partial<OrderDetail> = {}, invoiceHref?: string) {
  const full: OrderDetail = {
    order: detail.order ?? buildOrder(),
    shipments: detail.shipments ?? [],
    payment: detail.payment ?? null,
  };

  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <OrderDetailView
        detail={full}
        {...(invoiceHref === undefined ? {} : { invoiceHref })}
      />
    </NextIntlClientProvider>,
  );
}

describe("OrderDetailView", () => {
  it("shows the order number and status", () => {
    renderDetail();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "NX-2026-000123",
    );
    expect(screen.getByText("Enviado")).toBeInTheDocument();
  });

  it("links back to the order list", () => {
    renderDetail();

    expect(
      screen.getByRole("link", { name: /Volver a mis pedidos/ }),
    ).toHaveAttribute("href", "/orders");
  });

  describe("line items", () => {
    it("renders each line with its snapshotted name, quantity and totals", () => {
      renderDetail();

      expect(screen.getByText("Creatina Monohidrato")).toBeInTheDocument();
      expect(screen.getByText("500 g")).toBeInTheDocument();
      expect(screen.getByText("REF NX-CRE-500")).toBeInTheDocument();

      // Both fixture lines have quantity 1, so unit price and line total are the
      // same figure and legitimately appear twice per row. Asserting "at least
      // one" would pass even if the line-total column stopped rendering.
      expect(screen.getAllByText(/89,99/)).toHaveLength(2);
      expect(screen.getAllByText(/24,99/)).toHaveLength(2);
    });

    it("shows the shipped batch lot, which the public FAQ promises", () => {
      renderDetail();

      expect(screen.getByText("Lote LOT-2026-041")).toBeInTheDocument();
    });

    it("omits the batch line for items with no recorded lot", () => {
      renderDetail();

      // The second fixture line has batchLotCode: null.
      expect(screen.queryByText(/Lote null/)).not.toBeInTheDocument();
    });
  });

  describe("totals", () => {
    it("renders the full breakdown and the grand total", () => {
      renderDetail();

      const summary = screen.getByRole("region", { name: "Resumen" });
      expect(within(summary).getByText(/114,98/)).toBeInTheDocument(); // subtotal
      expect(within(summary).getByText(/-4,00/)).toBeInTheDocument(); // discount
      expect(within(summary).getByText(/10,00/)).toBeInTheDocument(); // shipping
      expect(within(summary).getByText(/19,96/)).toBeInTheDocument(); // tax
      expect(within(summary).getByText(/120,98/)).toBeInTheDocument(); // grand total
    });

    it("hides the discount row when nothing was discounted", () => {
      // A "-0,00 €" line is noise that makes customers wonder what they lost.
      renderDetail({ order: buildOrder({ discountTotal: 0 }) });

      const summary = screen.getByRole("region", { name: "Resumen" });
      expect(within(summary).queryByText("Descuento")).not.toBeInTheDocument();
    });

    it("shows a refunded row only once money has actually gone back", () => {
      renderDetail({
        order: buildOrder({ refundedTotal: 2_499, status: "PARTIALLY_REFUNDED" }),
      });

      const summary = screen.getByRole("region", { name: "Resumen" });
      expect(within(summary).getByText("Reembolsado")).toBeInTheDocument();
      expect(within(summary).getByText(/-24,99/)).toBeInTheDocument();
    });
  });

  describe("payment", () => {
    it("shows the payment status and masked card when a payment exists", () => {
      renderDetail({ payment: buildPayment() });

      const payment = screen.getByRole("region", { name: "Pago" });
      expect(within(payment).getByText("Pagado")).toBeInTheDocument();
      expect(within(payment).getByText("visa terminada en 4242")).toBeInTheDocument();
    });

    it("tells the customer we are still confirming while awaiting payment", () => {
      // An order becomes PAID only via a signed provider webhook, so this state is
      // normal for seconds after checkout and must not read as a failure.
      renderDetail({ order: buildOrder({ status: "AWAITING_PAYMENT", paidAt: null }) });

      const payment = screen.getByRole("region", { name: "Pago" });
      expect(within(payment).getByText(/Estamos confirmando tu pago/)).toBeInTheDocument();
    });

    it("says the payment failed when the order failed", () => {
      renderDetail({ order: buildOrder({ status: "FAILED", paidAt: null }) });

      const payment = screen.getByRole("region", { name: "Pago" });
      expect(within(payment).getByText(/El pago no se ha completado/)).toBeInTheDocument();
    });
  });

  describe("shipments", () => {
    it("explains that nothing has shipped yet when there are no parcels", () => {
      renderDetail({ shipments: [] });

      const shipments = screen.getByRole("region", { name: "Envíos" });
      expect(
        within(shipments).getByText(/Todavía no se ha enviado/),
      ).toBeInTheDocument();
    });

    it("renders carrier, tracking number and an external tracking link", () => {
      renderDetail({ shipments: [buildShipment()] });

      const shipments = screen.getByRole("region", { name: "Envíos" });
      // Exact match: /SEUR/ also matches the tracking number "SEUR-9981234",
      // so a loose regex here would pass with the carrier name missing.
      expect(within(shipments).getByText("SEUR")).toBeInTheDocument();
      expect(within(shipments).getByText(/SEUR-9981234/)).toBeInTheDocument();

      const link = within(shipments).getByRole("link", { name: "Seguir el envío" });
      expect(link).toHaveAttribute("href", "https://www.seur.com/track/SEUR-9981234");
      // Carrier sites are third-party: never hand them window.opener.
      expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    });

    it("renders one entry per parcel, because an order can ship in several", () => {
      renderDetail({
        shipments: [
          buildShipment(),
          buildShipment({
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            carrier: "Correos Express",
            trackingNumber: "CEX-5512",
            trackingUrl: null,
            status: "DELIVERED",
            deliveredAt: "2026-03-05T11:00:00.000Z",
          }),
        ],
      });

      const shipments = screen.getByRole("region", { name: "Envíos" });
      expect(within(shipments).getAllByRole("listitem")).toHaveLength(2);
      expect(within(shipments).getByText(/Correos Express/)).toBeInTheDocument();
      expect(within(shipments).getByText(/Entregado el/)).toBeInTheDocument();
    });
  });

  describe("invoice", () => {
    it("shows the invoice number and a download link when one is available", () => {
      renderDetail({}, "https://files.test/invoices/INV-2026-000045.pdf");

      const invoice = screen.getByRole("region", { name: "Factura" });
      expect(within(invoice).getByText("Factura INV-2026-000045")).toBeInTheDocument();
      expect(
        within(invoice).getByRole("link", { name: /Descargar factura/ }),
      ).toBeInTheDocument();
    });

    it("explains the invoice is pending when the order has no number yet", () => {
      // Invoice numbers come from a gap-free sequence allocated at PAID only,
      // so a null number is the normal state of an unpaid order, not an error.
      renderDetail({
        order: buildOrder({
          invoiceNumber: null,
          status: "AWAITING_PAYMENT",
          paidAt: null,
        }),
      });

      const invoice = screen.getByRole("region", { name: "Factura" });
      expect(within(invoice).getByText(/La factura estará disponible/)).toBeInTheDocument();
    });

    it("omits the download link when no file URL has been issued", () => {
      renderDetail();

      const invoice = screen.getByRole("region", { name: "Factura" });
      expect(
        within(invoice).queryByRole("link", { name: /Descargar factura/ }),
      ).not.toBeInTheDocument();
    });
  });

  describe("addresses", () => {
    it("renders the snapshotted shipping and billing addresses", () => {
      renderDetail();

      const addresses = screen.getByRole("region", { name: "Direcciones" });
      expect(within(addresses).getAllByText("Calle Mayor 12")).toHaveLength(2);
      expect(within(addresses).getAllByText("28013 Madrid")).toHaveLength(2);
    });

    it("skips address lines the customer left blank", () => {
      // company, line2, region and phone are all null in the fixture; rendering
      // them would leave visible gaps in the address block.
      renderDetail();

      const addresses = screen.getByRole("region", { name: "Direcciones" });
      expect(within(addresses).queryByText("null")).not.toBeInTheDocument();
    });
  });
});
