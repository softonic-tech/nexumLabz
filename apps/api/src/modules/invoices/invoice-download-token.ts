import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const claimsSchema = z
  .object({
    orderNumber: z.string().regex(/^NX-\d{4}-\d{6}$/),
    invoiceNumber: z.string().min(1).max(32),
    email: z.string().email().max(254),
    expiresAt: z.number().int().positive(),
  })
  .strict();

export type InvoiceDownloadClaims = z.infer<typeof claimsSchema>;

const TOKEN_TTL_SECONDS = 180 * 24 * 60 * 60;

function signature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("base64url");
}

export function createInvoiceDownloadToken(
  input: Omit<InvoiceDownloadClaims, "expiresAt">,
  secret: string,
  now: Date = new Date(),
): string {
  const claims = claimsSchema.parse({
    ...input,
    expiresAt: Math.floor(now.getTime() / 1000) + TOKEN_TTL_SECONDS,
  });
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  return `${payload}.${signature(payload, secret)}`;
}

export function verifyInvoiceDownloadToken(
  token: string,
  secret: string,
  now: Date = new Date(),
): InvoiceDownloadClaims | null {
  const [payload, providedSignature, ...extra] = token.split(".");
  if (payload === undefined || providedSignature === undefined || extra.length > 0) {
    return null;
  }

  const expectedSignature = Buffer.from(signature(payload, secret), "base64url");
  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(providedSignature, "base64url");
  } catch {
    return null;
  }
  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    return null;
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const parsed = claimsSchema.safeParse(decoded);
  if (!parsed.success || parsed.data.expiresAt <= Math.floor(now.getTime() / 1000)) {
    return null;
  }
  return parsed.data;
}
