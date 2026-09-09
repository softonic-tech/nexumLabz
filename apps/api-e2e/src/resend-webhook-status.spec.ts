import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { ResendWebhookService } from "../../api/src/modules/email/webhook/resend-webhook.service";
import type { ResendWebhookEnvelope } from "../../api/src/modules/email/webhook/resend-webhook.schemas";
import { isDockerAvailable, startTestDatabase, type TestDatabase } from "./harness";

/**
 * Delivery status, against a real Postgres.
 *
 * Two of the guarantees here are TRANSACTIONAL and cannot be shown with a fake:
 * the dedupe insert shares a transaction with the status change, and the
 * monotonic guard reads the current row inside it. A fake client would model
 * both and prove neither.
 *
 * The third is ordering. Provider events arrive out of order — Resend retries on
 * any non-2xx, and `email.sent` can land after `email.delivered` — so a
 * transition is applied only when it moves the delivery FORWARD.
 */

const RUN = isDockerAvailable();

describe.skipIf(!RUN)("Resend delivery status (real Postgres)", () => {
  let db: TestDatabase;
  let service: ResendWebhookService;

  beforeAll(async () => {
    db = await startTestDatabase();
    service = new ResendWebhookService(db.prisma);
  }, 180_000);

  afterAll(async () => {
    await db?.stop();
  });

  afterEach(async () => {
    await db.reset();
  });

  const MESSAGE_ID = "re_abc123";

  async function seedEvent(status: string, providerMessageId: string | null = MESSAGE_ID) {
    return db.prisma.emailEvent.create({
      data: {
        recipient: "buyer@nexumlabs.test",
        templateKey: "order-confirmation",
        locale: "es",
        status: status as never,
        providerMessageId,
        attempts: 1,
      },
    });
  }

  function envelope(type: string, overrides: Partial<{ bounce: unknown }> = {}) {
    return {
      type,
      data: {
        email_id: MESSAGE_ID,
        ...(overrides.bounce === undefined ? {} : { bounce: overrides.bounce }),
      },
    } as ResendWebhookEnvelope;
  }

  async function statusOf(id: string): Promise<string> {
    const row = await db.prisma.emailEvent.findUniqueOrThrow({ where: { id } });
    return row.status;
  }

  it("advances SENT to DELIVERED", async () => {
    const event = await seedEvent("SENT");
    const outcome = await service.apply(envelope("email.delivered"), "evt_1");

    expect(outcome.status).toBe("applied");
    expect(await statusOf(event.id)).toBe("DELIVERED");
  });

  it("records a bounce WITH the provider's reason", async () => {
    const event = await seedEvent("SENT");
    await service.apply(
      envelope("email.bounced", {
        bounce: { type: "Permanent", subType: "General", message: "mailbox does not exist" },
      }),
      "evt_2",
    );

    const row = await db.prisma.emailEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(row.status).toBe("BOUNCED");
    // The only thing that explains the bounce to an operator.
    expect(row.error).toContain("mailbox does not exist");
  });

  it("lets a COMPLAINT override a delivery, because it happens afterwards", async () => {
    const event = await seedEvent("DELIVERED");
    const outcome = await service.apply(envelope("email.complained"), "evt_3");

    expect(outcome.status).toBe("applied");
    expect(await statusOf(event.id)).toBe("COMPLAINED");
  });

  describe("out-of-order delivery", () => {
    it("does NOT regress DELIVERED back to SENT", async () => {
      const event = await seedEvent("DELIVERED");
      const outcome = await service.apply(envelope("email.sent"), "evt_4");

      expect(outcome.status).toBe("stale");
      expect(await statusOf(event.id)).toBe("DELIVERED");
    });

    it("does NOT regress a BOUNCE back to DELIVERED", async () => {
      const event = await seedEvent("BOUNCED");
      const outcome = await service.apply(envelope("email.delivered"), "evt_5");

      expect(outcome.status).toBe("stale");
      expect(await statusOf(event.id)).toBe("BOUNCED");
    });
  });

  describe("idempotency", () => {
    it("applies the SAME event id only once", async () => {
      const event = await seedEvent("SENT");
      const first = await service.apply(envelope("email.delivered"), "evt_dup");
      const second = await service.apply(envelope("email.delivered"), "evt_dup");

      expect(first.status).toBe("applied");
      // Resend retries on any non-2xx; without dedupe a slow handler would
      // re-apply the same outcome on every retry.
      expect(second.status).toBe("duplicate");
      expect(await statusOf(event.id)).toBe("DELIVERED");
    });

    it("still records the event id when nothing matched, so retries stop", async () => {
      const first = await service.apply(envelope("email.delivered"), "evt_unmatched");
      const second = await service.apply(envelope("email.delivered"), "evt_unmatched");

      expect(first.status).toBe("unmatched");
      expect(second.status).toBe("duplicate");
    });
  });

  it("ignores engagement events rather than overwriting the status", async () => {
    const event = await seedEvent("DELIVERED");
    // An open is not a delivery outcome; folding it into `status` would replace
    // DELIVERED with something that says strictly less.
    const outcome = await service.apply(envelope("email.opened"), "evt_6");

    expect(outcome.status).toBe("ignored");
    expect(await statusOf(event.id)).toBe("DELIVERED");
  });

  it("does not touch rows belonging to a different message", async () => {
    const mine = await seedEvent("SENT");
    const other = await seedEvent("SENT", "re_someone_else");

    await service.apply(envelope("email.bounced"), "evt_7");

    expect(await statusOf(mine.id)).toBe("BOUNCED");
    expect(await statusOf(other.id)).toBe("SENT");
  });
});
