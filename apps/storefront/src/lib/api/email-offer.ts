import { emailOfferRequestSchema, emailOfferResponseSchema, type EmailOfferResponse } from "@nexum/contracts";
import type { z } from "zod";
import { apiRequest } from "./http";

export type EmailOfferSubmission = z.input<typeof emailOfferRequestSchema>;

export async function requestEmailOffer(input: EmailOfferSubmission): Promise<EmailOfferResponse> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/email-offer",
    schema: emailOfferResponseSchema,
    body: emailOfferRequestSchema.parse(input),
    cache: "no-store",
  });
  return data;
}
