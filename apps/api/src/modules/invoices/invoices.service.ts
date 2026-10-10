import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import { PrismaService } from "../prisma/prisma.service";
import { SERVER_CONFIG } from "../config/config.module";
import { verifyInvoiceDownloadToken } from "./invoice-download-token";
import { renderReceiptPdf } from "./receipt-pdf";

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SERVER_CONFIG) private readonly config: Pick<ServerEnv, "JWT_ACCESS_SECRET">,
  ) {}

  async download(orderNumber: string, token: string): Promise<{ bytes: Uint8Array; filename: string }> {
    const claims = verifyInvoiceDownloadToken(token, this.config.JWT_ACCESS_SECRET);
    if (claims === null || claims.orderNumber !== orderNumber) {
      throw new NotFoundException("Invoice receipt not found.");
    }

    const order = await this.prisma.order.findUnique({
      where: { orderNumber },
      include: { items: { orderBy: { id: "asc" } } },
    });
    if (
      order === null ||
      order.invoiceNumber !== claims.invoiceNumber ||
      order.email.toLowerCase() !== claims.email.toLowerCase()
    ) {
      throw new NotFoundException("Invoice receipt not found.");
    }

    const bytes = await renderReceiptPdf({
      orderNumber: order.orderNumber,
      invoiceNumber: order.invoiceNumber,
      locale: order.locale,
      email: order.email,
      currency: order.currency,
      placedAt: order.placedAt,
      paidAt: order.paidAt,
      billFirstName: order.billFirstName,
      billLastName: order.billLastName,
      billCompany: order.billCompany,
      billLine1: order.billLine1,
      billLine2: order.billLine2,
      billCity: order.billCity,
      billRegion: order.billRegion,
      billPostalCode: order.billPostalCode,
      billCountryCode: order.billCountryCode,
      vatNumber: order.vatNumber,
      subtotal: order.subtotal,
      discountTotal: order.discountTotal,
      shippingTotal: order.shippingTotal,
      taxTotal: order.taxTotal,
      grandTotal: order.grandTotal,
      items: order.items.map((item) => ({
        productName: item.productName,
        variantName: item.variantName,
        sku: item.sku,
        quantity: item.quantity,
        lineTotalGross: item.lineTotalGross,
      })),
    });

    return { bytes, filename: `${order.invoiceNumber}.pdf` };
  }
}
