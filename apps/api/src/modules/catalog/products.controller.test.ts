import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { createLogger } from "@nexum/observability";
import { httpServerOf } from "@nexum/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { AllExceptionsFilter } from "../../common/filters/all-exceptions.filter";
import { ThrottleGuard } from "../throttler/throttle.guard";
import { CatalogError } from "./catalog.errors";
import { ProductsController } from "./products.controller";
import { ProductsService } from "./products.service";

/**
 * `GET /products/:slug/coa?variantId=` — the STABLE certificate link.
 *
 * The product page is ISR-cached, so it must never embed a signed URL that
 * expires. It links here instead, and this route signs at click time and
 * 302s. What is pinned: the redirect carries exactly the URL the service
 * signed for THE REQUESTED VARIANT, it is not cacheable, a missing COA is a
 * 404, and the variant id is validated at the boundary.
 */

const VARIANT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SIGNED = "https://s3.example.com/nexum-coa/coa/x.pdf?X-Amz-Signature=abc";

let app: INestApplication;
let coaUrlFor: Mock<(slug: string, variantId: string) => Promise<string>>;

beforeAll(async () => {
  coaUrlFor = vi.fn(async () => SIGNED);

  const moduleRef = await Test.createTestingModule({
    controllers: [ProductsController],
    providers: [{ provide: ProductsService, useValue: { coaUrlFor } }],
  })
    .overrideGuard(ThrottleGuard)
    .useValue({ canActivate: () => true })
    .compile();

  app = moduleRef.createNestApplication();
  app.useGlobalFilters(
    new AllExceptionsFilter(
      createLogger({ level: "silent", nodeEnv: "test", serviceName: "catalog-test" }),
      false,
    ),
  );
  await app.init();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  coaUrlFor.mockClear();
});

describe("GET /products/:slug/coa", () => {
  it("302s to a freshly signed URL for the requested variant", async () => {
    const response = await request(httpServerOf(app))
      .get(`/products/creatina/coa?variantId=${VARIANT_ID}`)
      .redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers["location"]).toBe(SIGNED);
    expect(coaUrlFor).toHaveBeenCalledWith("creatina", VARIANT_ID);
  });

  it("is never cached — the target expires, the link must not", async () => {
    const response = await request(httpServerOf(app))
      .get(`/products/creatina/coa?variantId=${VARIANT_ID}`)
      .redirects(0);

    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("404s when the variant has no certificate", async () => {
    coaUrlFor.mockRejectedValueOnce(CatalogError.notFound("Certificate of analysis"));

    const response = await request(httpServerOf(app))
      .get(`/products/creatina/coa?variantId=${VARIANT_ID}`)
      .redirects(0);

    expect(response.status).toBe(404);
    expect(response.headers["location"]).toBeUndefined();
  });

  it("400s a missing or malformed variantId without calling the service", async () => {
    const missing = await request(httpServerOf(app)).get("/products/creatina/coa").redirects(0);
    const malformed = await request(httpServerOf(app))
      .get("/products/creatina/coa?variantId=not-a-uuid")
      .redirects(0);
    const extra = await request(httpServerOf(app))
      .get(`/products/creatina/coa?variantId=${VARIANT_ID}&lot=1`)
      .redirects(0);

    expect(missing.status).toBe(400);
    expect(malformed.status).toBe(400);
    expect(extra.status).toBe(400);
    expect(coaUrlFor).not.toHaveBeenCalled();
  });
});
