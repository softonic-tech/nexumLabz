import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetServerConfigCache } from "@nexum/config";
import { AppModule } from "./app.module";
import { PrismaService } from "./modules/prisma/prisma.service";
import { SERVER_CONFIG } from "./modules/config/config.module";

/**
 * Proves the ENTIRE module graph resolves — every placeholder domain module,
 * the global config/logger/prisma providers, and the middleware registration.
 *
 * This is the test that catches a circular import or a missing provider the
 * moment it is introduced, rather than at `listen()` on a deploy. Prisma is
 * overridden so no database is required.
 */

const TEST_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  DIRECT_DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  JWT_ACCESS_SECRET: "a".repeat(32),
  STRIPE_SECRET_KEY: "sk_test_abc",
  STRIPE_WEBHOOK_SECRET: "whsec_abc",
  STRIPE_API_VERSION: "2025-08-27.basil",
  EMAIL_TRANSPORT: "smtp",
  SMTP_URL: "smtp://localhost:1025",
  EMAIL_FROM: "no-reply@example.com",
  S3_ENDPOINT: "http://localhost:9000",
  S3_BUCKET: "nexum-media",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  CORS_ALLOWED_ORIGINS: "http://localhost:3000",
  STOREFRONT_URL: "http://localhost:3000",
  DASHBOARD_URL: "http://localhost:3001",
  REVALIDATE_SIGNING_SECRET: "b".repeat(32),
};

let savedEnv: NodeJS.ProcessEnv;

beforeEach(() => {
  savedEnv = process.env;
  process.env = { ...TEST_ENV };
  resetServerConfigCache();
});

afterEach(() => {
  process.env = savedEnv;
  resetServerConfigCache();
});

describe("AppModule", () => {
  it("resolves the complete module graph without a database", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: async () => undefined,
        $disconnect: async () => undefined,
        ping: async () => undefined,
      })
      .compile();

    expect(moduleRef).toBeDefined();
    await moduleRef.close();
  });

  it("exposes the validated config under SERVER_CONFIG", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: async () => undefined,
        $disconnect: async () => undefined,
        ping: async () => undefined,
      })
      .compile();

    const config = moduleRef.get<{ PORT: number; NODE_ENV: string }>(SERVER_CONFIG);

    expect(config.PORT).toBe(3333);
    expect(config.NODE_ENV).toBe("test");
    await moduleRef.close();
  });
});
