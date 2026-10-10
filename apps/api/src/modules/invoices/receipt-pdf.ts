import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export interface ReceiptOrder {
  readonly orderNumber: string;
  readonly invoiceNumber: string;
  readonly locale: string;
  readonly email: string;
  readonly currency: string;
  readonly placedAt: Date;
  readonly paidAt: Date | null;
  readonly billFirstName: string;
  readonly billLastName: string;
  readonly billCompany: string | null;
  readonly billLine1: string;
  readonly billLine2: string | null;
  readonly billCity: string;
  readonly billRegion: string | null;
  readonly billPostalCode: string;
  readonly billCountryCode: string;
  readonly vatNumber: string | null;
  readonly subtotal: number;
  readonly discountTotal: number;
  readonly shippingTotal: number;
  readonly taxTotal: number;
  readonly grandTotal: number;
  readonly items: readonly {
    readonly productName: string;
    readonly variantName: string | null;
    readonly sku: string;
    readonly quantity: number;
    readonly lineTotalGross: number;
  }[];
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const INK = rgb(0.08, 0.09, 0.14);
const MUTED = rgb(0.38, 0.40, 0.47);
const BLUE = rgb(0.20, 0.20, 0.88);

const RECEIPT_COPY = {
  en: {
    title: "Payment receipt",
    invoice: "Invoice",
    issued: "Issued",
    billedTo: "Billed to",
    items: "Items",
    subtotal: "Subtotal",
    discount: "Discount",
    shipping: "Shipping",
    tax: "Tax",
    total: "Total paid",
    vat: "VAT number",
    confirmation: "This document confirms payment for the order listed above.",
  },
  es: {
    title: "Recibo de pago",
    invoice: "Factura",
    issued: "Fecha de emisión",
    billedTo: "Facturado a",
    items: "Artículos",
    subtotal: "Subtotal",
    discount: "Descuento",
    shipping: "Envío",
    tax: "Impuestos",
    total: "Total pagado",
    vat: "NIF-IVA",
    confirmation: "Este documento confirma el pago del pedido indicado.",
  },
  fr: {
    title: "Reçu de paiement",
    invoice: "Facture",
    issued: "Date d’émission",
    billedTo: "Facturé à",
    items: "Articles",
    subtotal: "Sous-total",
    discount: "Remise",
    shipping: "Livraison",
    tax: "Taxes",
    total: "Total payé",
    vat: "N° de TVA",
    confirmation: "Ce document confirme le paiement de la commande indiquée.",
  },
} as const;

function money(amount: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount / 100);
}

function wrap(text: string, font: Awaited<ReturnType<PDFDocument["embedFont"]>>, size: number, width: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line.length === 0 ? word : `${line} ${word}`;
    if (font.widthOfTextAtSize(candidate, size) > width && line.length > 0) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

export async function renderReceiptPdf(order: ReceiptOrder): Promise<Uint8Array> {
  const copy = RECEIPT_COPY[order.locale as keyof typeof RECEIPT_COPY] ?? RECEIPT_COPY.en;
  const document = await PDFDocument.create();
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  let page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const drawText = (text: string, size = 10, font = regular, color = INK): void => {
    page.drawText(text, { x: MARGIN, y, size, font, color });
    y -= size + 5;
  };
  const drawWrapped = (text: string, size = 10, font = regular, color = INK): void => {
    for (const line of wrap(text, font, size, PAGE_WIDTH - MARGIN * 2)) drawText(line, size, font, color);
  };
  const ensureRoom = (height: number): void => {
    if (y - height < MARGIN) {
      page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN;
    }
  };

  drawText("Nexum Labs", 22, bold, BLUE);
  drawText(copy.title, 16, bold);
  drawText(`${copy.invoice} ${order.invoiceNumber}`, 11, bold);
  drawText(`Order ${order.orderNumber}`, 10, regular, MUTED);
  drawText(`${copy.issued}: ${new Intl.DateTimeFormat(order.locale, { dateStyle: "long" }).format(order.paidAt ?? order.placedAt)}`, 10, regular, MUTED);
  y -= 12;

  drawText(copy.billedTo, 11, bold);
  drawWrapped(`${order.billFirstName} ${order.billLastName}`, 10);
  if (order.billCompany !== null) drawWrapped(order.billCompany, 10);
  drawWrapped(order.billLine1, 10);
  if (order.billLine2 !== null) drawWrapped(order.billLine2, 10);
  drawWrapped(`${order.billPostalCode} ${order.billCity}${order.billRegion === null ? "" : `, ${order.billRegion}`}, ${order.billCountryCode}`, 10);
  drawWrapped(order.email, 10, regular, MUTED);
  if (order.vatNumber !== null) drawWrapped(`${copy.vat}: ${order.vatNumber}`, 10, regular, MUTED);
  y -= 14;

  drawText(copy.items, 11, bold);
  page.drawLine({ start: { x: MARGIN, y: y + 3 }, end: { x: PAGE_WIDTH - MARGIN, y: y + 3 }, thickness: 1, color: BLUE });
  y -= 10;
  for (const item of order.items) {
    const label = `${item.quantity} × ${item.productName}${item.variantName === null ? "" : ` — ${item.variantName}`} · ${item.sku}`;
    const lines = wrap(label, regular, 9, PAGE_WIDTH - MARGIN * 2 - 105);
    ensureRoom(lines.length * 14 + 8);
    for (const line of lines) {
      page.drawText(line, { x: MARGIN, y, size: 9, font: regular, color: INK });
      y -= 13;
    }
    const amount = money(item.lineTotalGross, order.currency, order.locale);
    page.drawText(amount, { x: PAGE_WIDTH - MARGIN - regular.widthOfTextAtSize(amount, 9), y: y + 13, size: 9, font: regular, color: INK });
    y -= 5;
  }

  y -= 10;
  const totals = [
    [copy.subtotal, order.subtotal],
    [copy.discount, -order.discountTotal],
    [copy.shipping, order.shippingTotal],
    [copy.tax, order.taxTotal],
    [copy.total, order.grandTotal],
  ] as const;
  for (const [label, amount] of totals) {
    ensureRoom(18);
    const strong = label === copy.total;
    const size = strong ? 12 : 10;
    page.drawText(label, { x: PAGE_WIDTH - MARGIN - 190, y, size, font: strong ? bold : regular, color: strong ? INK : MUTED });
    const value = money(amount, order.currency, order.locale);
    page.drawText(value, { x: PAGE_WIDTH - MARGIN - regular.widthOfTextAtSize(value, size), y, size, font: strong ? bold : regular, color: strong ? INK : MUTED });
    y -= 18;
  }

  drawWrapped(copy.confirmation, 9, regular, MUTED);
  return document.save();
}
