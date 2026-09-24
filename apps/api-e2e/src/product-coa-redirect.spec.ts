import "reflect-metadata";

import { Test } from "@nestjs/testing";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ExpressAdapter } from "@nestjs/platform-express";
import { resetServerConfigCache } from "@nexum/config";
import { publicProductSchema } from "@nexum/contracts";
import { TEST_WHOP_WEBHOOK_SECRET } from "@nexum/testing";
import { createLogger } from "@nexum/observability";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "../../api/src/app.module";
import { API_GLOBAL_PREFIX } from "../../api/src/common/api-paths";
import { AllExceptionsFilter } from "../../api/src/common/filters/all-exceptions.filter";
import { WHOP_GATEWAY } from "../../api/src/modules/payments/whop/whop.gateway";
import { FakeWhopGateway } from "../../api/src/modules/payments/testing/fake-whop.gateway";
import { isDockerAvailable, startTestDatabase, type TestDatabase } from "./harness";

/**
 * THE STABLE COA LINK, AGAINST REAL POSTGRES (spec 2026-09-24 §9).
 *
 * The product page is ISR-cached, so it links to
 * `GET /v1/products/:slug/coa?variantId=` instead of embedding a signed URL
 * that expires. What only the real stack proves: the redirect picks the
 * REQUESTED variant's NEWEST batch (not the first variant with one), a newer
 * lot without a certificate is a 404 rather than an older lot's PDF, the
 * public product payload carries `hasCoa` and no signed URL, and product form
 * + purity label reach the public shape from the new columns.
 */

const TEST_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  JWT_ACCESS_SECRET: "a".repeat(32),
  WHOP_ENVIRONMENT: "live",
  WHOP_API_KEY: "whop_test_abc123def456ghi789",
  WHOP_ACCOUNT_ID: "biz_test_1",
  WHOP_PRODUCT_ID: "prod_test_1",
  WHOP_WEBHOOK_SECRET: TEST_WHOP_WEBHOOK_SECRET,
  WHOP_API_VERSION_DATE: "2026-08-14",
  EMAIL_TRANSPORT: "smtp",
  SMTP_URL: "smtp://localhost:1025",
  EMAIL_FROM: "no-reply@example.com",
  S3_ENDPOINT: "http://localhost:9000",
  S3_BUCKET: "nexum-media",
  S3_BUCKET_COA: "nexum-coa",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  CORS_ALLOWED_ORIGINS: "http://localhost:3000",
  STOREFRONT_URL: "http://localhost:3000",
  DASHBOARD_URL: "http://localhost:3001",
  REVALIDATE_SIGNING_SECRET: "b".repeat(32),
};

describe.skipIf(!isDockerAvailable())("GET /v1/products/:slug/coa — stable COA redirect", () => {
  let db: TestDatabase;
  let app: NestExpressApplication;
  let savedEnv: NodeJS.ProcessEnv;

  /** Variant with a certificate on its newest lot. */
  let withCoaId = "";
  /** Variant whose NEWEST lot has no certificate, though an older one did. */
  let newerLotWithoutCoaId = "";
  /** Variant with no batch at all. */
  let noBatchId = "";
  /** A variant of a DIFFERENT product, with a certificate. */
  let foreignVariantId = "";

  beforeAll(async () => {
    savedEnv = process.env;
    db = await startTestDatabase();
    process.env = { ...TEST_ENV, DATABASE_URL: db.databaseUrl, DIRECT_DATABASE_URL: db.databaseUrl };
    resetServerConfigCache();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHOP_GATEWAY)
      .useValue(new FakeWhopGateway())
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>(new ExpressAdapter());
    app.setGlobalPrefix(API_GLOBAL_PREFIX);
    app.useGlobalFilters(
      new AllExceptionsFilter(createLogger({ level: "silent", nodeEnv: "test", serviceName: "api-e2e" }), false),
    );
    await app.init();

    async function product(slug: string, extra: { form?: "SOLUTION"; purityLabel?: string } = {}) {
      return db.prisma.product.create({
        data: {
          slug,
          status: "ACTIVE",
          ...extra,
          translations: {
            create: [{ locale: "es", name: slug, shortDescription: "", description: "" }],
          },
        },
      });
    }

    async function variant(productId: string, sku: string) {
      const created = await db.prisma.productVariant.create({
        data: {
          productId,
          sku,
          // `@@unique([productId, options])`: each size is its own option set.
          options: { size: sku },
          currency: "EUR",
          taxRateBps: 2100,
          priceNet: 1000,
          priceTax: 210,
          priceGross: 1210,
        },
      });
      await db.prisma.inventoryItem.create({ data: { variantId: created.id, onHand: 5, reserved: 0 } });
      return created.id;
    }

    const bpc = await product("bpc-157", { form: "SOLUTION", purityLabel: "≥99% HPLC" });
    withCoaId = await variant(bpc.id, "NX-BPC-5");
    newerLotWithoutCoaId = await variant(bpc.id, "NX-BPC-10");
    noBatchId = await variant(bpc.id, "NX-BPC-20");

    await db.prisma.batch.create({
      data: {
        variantId: withCoaId,
        lotCode: "LOT-A1",
        purityPercent: 99.42,
        testedAt: new Date("2026-08-01T00:00:00.000Z"),
        testMethod: "HPLC",
        coaObjectKey: "coa/lot-a1/report.pdf",
      },
    });
    await db.prisma.batch.create({
      data: {
        variantId: newerLotWithoutCoaId,
        lotCode: "LOT-B1",
        purityPercent: 99.1,
        testedAt: new Date("2026-07-01T00:00:00.000Z"),
        testMethod: "HPLC",
        coaObjectKey: "coa/lot-b1-old/report.pdf",
      },
    });
    await db.prisma.batch.create({
      data: {
        variantId: newerLotWithoutCoaId,
        lotCode: "LOT-B2",
        purityPercent: 99.3,
        testedAt: new Date("2026-09-01T00:00:00.000Z"),
        testMethod: "HPLC",
        coaObjectKey: null,
      },
    });

    const other = await product("tb-500");
    foreignVariantId = await variant(other.id, "NX-TB-5");
    await db.prisma.batch.create({
      data: {
        variantId: foreignVariantId,
        lotCode: "LOT-T1",
        purityPercent: 98.9,
        testedAt: new Date("2026-08-01T00:00:00.000Z"),
        testMethod: "HPLC",
        coaObjectKey: "coa/lot-t1/report.pdf",
      },
    });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
    process.env = savedEnv;
    resetServerConfigCache();
  });

  function coa(slug: string, variantId: string) {
    return request(app.getHttpServer())
      .get(`/v1/products/${slug}/coa`)
      .query({ variantId })
      .redirects(0);
  }

  it("302s to a freshly signed URL for the requested variant's certificate", async () => {
    const response = await coa("bpc-157", withCoaId);

    expect(response.status).toBe(302);
    expect(response.headers["cache-control"]).toBe("no-store");
    const location = new URL(String(response.headers["location"]));
    expect(location.pathname).toBe("/nexum-coa/coa/lot-a1/report.pdf");
    expect(location.searchParams.get("X-Amz-Signature")).not.toBeNull();
    expect(location.searchParams.get("X-Amz-Expires")).toBe("300");
  });

  it("404s when the variant's NEWEST lot has no certificate — never an older lot's PDF", async () => {
    expect((await coa("bpc-157", newerLotWithoutCoaId)).status).toBe(404);
  });

  it("404s a variant with no batch at all", async () => {
    expect((await coa("bpc-157", noBatchId)).status).toBe(404);
  });

  it("404s a variant that belongs to a DIFFERENT product", async () => {
    expect((await coa("bpc-157", foreignVariantId)).status).toBe(404);
  });

  it("404s an unknown product and 400s a malformed variant id", async () => {
    expect((await coa("no-such-product", withCoaId)).status).toBe(404);
    expect((await coa("bpc-157", "not-a-uuid")).status).toBe(400);
  });

  it("the public product carries hasCoa, form and purityLabel — and no signed URL", async () => {
    const response = await request(app.getHttpServer()).get("/v1/products/bpc-157");

    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain("X-Amz-Signature");
    const product = publicProductSchema.parse(response.body);
    expect(product.form).toBe("SOLUTION");
    expect(product.purityLabel).toBe("≥99% HPLC");

    const byId = new Map(product.variants.map((entry) => [entry.id, entry.batch]));
    expect(byId.get(withCoaId)?.hasCoa).toBe(true);
    expect(byId.get(newerLotWithoutCoaId)?.lotCode).toBe("LOT-B2");
    expect(byId.get(newerLotWithoutCoaId)?.hasCoa).toBe(false);
    expect(byId.get(noBatchId)).toBeNull();
  });
});
