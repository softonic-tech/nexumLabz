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
 * `GET /products/:slug/coa` — the STABLE link to the product's certificate.
 *
 * The product page is ISR-cached, so it must never embed a signed URL that
 * expires. It links here instead, and this route signs at click time and
 * 302s. What is pinned: the redirect carries exactly the URL the service
 * signed, it is not cacheable, and a certificate that is missing OR hidden by
 * the admin is a 404 (the service decides both; see its own suite).
 */

const SIGNED = "https://s3.example.com/nexum-coa/coa/x.pdf?X-Amz-Signature=abc";

let app: INestApplication;
let coaUrlFor: Mock<(slug: string) => Promise<string>>;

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
  it("302s to a freshly signed URL for the product's certificate", async () => {
    const response = await request(httpServerOf(app)).get("/products/creatina/coa").redirects(0);

    expect(response.status).toBe(302);
    expect(response.headers["location"]).toBe(SIGNED);
    expect(coaUrlFor).toHaveBeenCalledWith("creatina");
  });

  it("is never cached — the target expires, the link must not", async () => {
    const response = await request(httpServerOf(app)).get("/products/creatina/coa").redirects(0);

    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("404s when the certificate is missing or hidden", async () => {
    coaUrlFor.mockRejectedValueOnce(CatalogError.notFound("Certificate of analysis"));

    const response = await request(httpServerOf(app)).get("/products/creatina/coa").redirects(0);

    expect(response.status).toBe(404);
    expect(response.headers["location"]).toBeUndefined();
  });

  it("still serves a link from a stale page that carried the old ?variantId=", async () => {
    // The previous build linked per variant. A cached page from before the
    // switch must land on the product's certificate, not on a 400.
    const response = await request(httpServerOf(app))
      .get("/products/creatina/coa?variantId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")
      .redirects(0);

    expect(response.status).toBe(302);
    expect(coaUrlFor).toHaveBeenCalledWith("creatina");
  });

  it("400s a malformed slug without calling the service", async () => {
    const response = await request(httpServerOf(app)).get("/products/NOT_A_SLUG/coa").redirects(0);

    expect(response.status).toBe(400);
    expect(coaUrlFor).not.toHaveBeenCalled();
  });
});
