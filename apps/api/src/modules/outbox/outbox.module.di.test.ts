import "reflect-metadata";
import { Global, Module } from "@nestjs/common";
import { Test, type TestingModuleBuilder } from "@nestjs/testing";
import { describe, expect, it } from "vitest";

import type { ServerEnv } from "@nexum/config";
import type { Logger } from "@nexum/observability";

import { SERVER_CONFIG } from "../config/config.module";
import { LOGGER } from "../observability/logger.module";
import { PrismaService } from "../prisma/prisma.service";
import { EmailOutboxHandler } from "../email/email-outbox.handler";
import { CATALOG_SYNC_TOPICS } from "../payments/catalog-sync.outbox-handler";
import { OutboxDispatcher } from "./outbox.dispatcher";
import { OutboxModule } from "./outbox.module";
import { OutboxRunner } from "./outbox.runner";
import { OUTBOX_HANDLERS, type OutboxHandler } from "./outbox.types";

/**
 * DI GATE for the async tier.
 *
 * Nest resolves constructor dependencies from emitted decorator metadata, and a
 * token mismatch or a missing provider is a RUNTIME failure the type-checker
 * cannot see. This proves the whole OutboxModule → EmailModule → PaymentsModule
 * graph — the dispatcher, the runner, the `OUTBOX_HANDLERS` factory, the email
 * consumer and the catalog-sync consumers — actually constructs, without
 * needing a live database (the fakes are only ever stored, never called, during
 * `compile()`).
 */
const FAKE_CONFIG = {
  EMAIL_TRANSPORT: "smtp",
  EMAIL_FROM: "ops@nexum.test",
  DASHBOARD_URL: "https://dash.nexum.test",
  STOREFRONT_URL: "https://shop.nexum.test",
  LOG_LEVEL: "info",
  NODE_ENV: "test",
  TAGADA_API_KEY: "sk_crm_test_abc123def456ghi789",
  TAGADA_STORE_ID: "store_test_1",
  TAGADA_WEBHOOK_SECRET: "c".repeat(32),
  TAGADA_CHECKOUT_URL: "https://checkout.tagadapay.com",
} as unknown as ServerEnv;

const FAKE_LOGGER = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
} as unknown as Logger;

@Global()
@Module({
  providers: [
    { provide: SERVER_CONFIG, useValue: FAKE_CONFIG },
    { provide: LOGGER, useValue: FAKE_LOGGER },
  ],
  exports: [SERVER_CONFIG, LOGGER],
})
class TestInfraModule {}

/**
 * PaymentsModule pulls in the real (@Global) PrismaModule, whose PrismaService
 * builds a live PrismaClient from DATABASE_URL in its constructor. Override the
 * token so no client is ever constructed — the DI proof needs the graph to
 * WIRE, not a database to exist.
 */
function testingModule(): TestingModuleBuilder {
  return Test.createTestingModule({
    imports: [TestInfraModule, OutboxModule],
  })
    .overrideProvider(PrismaService)
    .useValue({} as unknown as PrismaService);
}

describe("OutboxModule — dependency injection", () => {
  it("resolves the dispatcher, runner and email consumer", async () => {
    const moduleRef = await testingModule().compile();

    expect(moduleRef.get(OutboxDispatcher)).toBeInstanceOf(OutboxDispatcher);
    expect(moduleRef.get(OutboxRunner)).toBeInstanceOf(OutboxRunner);
    expect(moduleRef.get(EmailOutboxHandler)).toBeInstanceOf(EmailOutboxHandler);

    await moduleRef.close();
  });

  it("registers a handler for every catalog topic that mirrors to TagadaPay", async () => {
    const moduleRef = await testingModule().compile();

    const handlers = moduleRef.get<readonly OutboxHandler[]>(OUTBOX_HANDLERS);
    const topics = new Set(handlers.map((handler) => handler.topic));

    // The email consumer is still there...
    expect(topics.has("email")).toBe(true);
    // ...and now so is a consumer for each catalog sync topic, so a product
    // create/update actually reaches TagadaPay instead of dead-lettering. The
    // mirror is load-bearing: checkout can only name a variant id, so a variant
    // that never synced is a variant that cannot be sold.
    for (const topic of CATALOG_SYNC_TOPICS) {
      expect(topics.has(topic)).toBe(true);
    }

    await moduleRef.close();
  });
});
