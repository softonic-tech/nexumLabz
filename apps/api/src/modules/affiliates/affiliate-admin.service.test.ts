import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { PrismaService } from "../prisma/prisma.service";
import { AffiliateAdminService } from "./affiliate-admin.service";

type Mock = ReturnType<typeof vi.fn>;

const AFFILIATE_ID = "11111111-1111-4111-8111-111111111111";

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: AFFILIATE_ID,
    name: "Ana García",
    country: "ES",
    socialHandle: "@ana.recovers",
    email: "ana@example.com",
    createdAt: new Date("2026-07-01T00:00:00.000Z"),
    updatedAt: new Date("2026-07-01T00:00:00.000Z"),
    deletedAt: null,
    ...overrides,
  };
}

interface Fakes {
  affiliate: { findUnique: Mock; findMany: Mock; create: Mock; update: Mock; updateMany: Mock };
  discount: { findMany: Mock };
  queryRaw: Mock;
}

async function buildService(
  overrides: Partial<{
    affiliate: Partial<Fakes["affiliate"]>;
    discount: Partial<Fakes["discount"]>;
    statsRows: readonly Record<string, unknown>[];
  }> = {},
): Promise<{ service: AffiliateAdminService; fakes: Fakes }> {
  const affiliate: Fakes["affiliate"] = {
    findUnique: vi.fn(async () => row()),
    findMany: vi.fn(async () => [row()]),
    create: vi.fn(async () => row()),
    update: vi.fn(async () => row()),
    updateMany: vi.fn(async () => ({ count: 1 })),
    ...overrides.affiliate,
  };
  const discount: Fakes["discount"] = {
    findMany: vi.fn(async () => []),
    ...overrides.discount,
  };
  const queryRaw = vi.fn(async () => overrides.statsRows ?? []);

  const moduleRef = await Test.createTestingModule({
    providers: [
      AffiliateAdminService,
      { provide: PrismaService, useValue: { affiliate, discount, $queryRaw: queryRaw } },
    ],
  }).compile();

  return {
    service: moduleRef.get(AffiliateAdminService),
    fakes: { affiliate, discount, queryRaw },
  };
}

describe("AffiliateAdminService.create", () => {
  it("stores the four fields the request named", async () => {
    const { service, fakes } = await buildService();

    await service.create({
      name: "Ana García",
      country: "ES",
      socialHandle: "@ana.recovers",
      email: "ana@example.com",
    });

    expect(fakes.affiliate.create).toHaveBeenCalledWith({
      data: {
        name: "Ana García",
        country: "ES",
        socialHandle: "@ana.recovers",
        email: "ana@example.com",
      },
    });
  });

  it("returns a fresh affiliate with zero stats — nothing has redeemed a code that does not exist yet", async () => {
    const { service } = await buildService();

    const created = await service.create({
      name: "Ana García",
      country: "ES",
      socialHandle: "@ana.recovers",
      email: "ana@example.com",
    });

    expect(created.discountCodes).toEqual([]);
    expect(created.redemptionCount).toBe(0);
    expect(created.revenueMinor).toBe(0);
  });
});

describe("AffiliateAdminService.get", () => {
  it("404s a missing affiliate rather than a raw Prisma null", async () => {
    const { service } = await buildService({ affiliate: { findUnique: vi.fn(async () => null) } });

    await expect(service.get(AFFILIATE_ID)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("attaches every LIVE coupon code currently assigned, in code order", async () => {
    const { service } = await buildService({
      discount: {
        findMany: vi.fn(async () => [
          { affiliateId: AFFILIATE_ID, code: "AMIGO10" },
          { affiliateId: AFFILIATE_ID, code: "AMIGO20" },
        ]),
      },
    });

    const affiliate = await service.get(AFFILIATE_ID);

    expect(affiliate.discountCodes).toEqual(["AMIGO10", "AMIGO20"]);
  });

  it("reports redemption count and revenue from the stats query", async () => {
    const { service } = await buildService({
      statsRows: [{ affiliateId: AFFILIATE_ID, redemptionCount: 12, revenueMinor: 45_600 }],
    });

    const affiliate = await service.get(AFFILIATE_ID);

    expect(affiliate.redemptionCount).toBe(12);
    expect(affiliate.revenueMinor).toBe(45_600);
  });

  it("reports zero stats, not a crash, for an affiliate the stats query returned no row for", async () => {
    const { service } = await buildService({ statsRows: [] });

    const affiliate = await service.get(AFFILIATE_ID);

    expect(affiliate.redemptionCount).toBe(0);
    expect(affiliate.revenueMinor).toBe(0);
  });
});

describe("AffiliateAdminService.list", () => {
  it("fetches stats and discount codes for the WHOLE page in one round trip each, not one per row", async () => {
    const { service, fakes } = await buildService({
      affiliate: {
        findMany: vi.fn(async () => [
          row({ id: "11111111-1111-4111-8111-111111111111" }),
          row({ id: "22222222-2222-4222-8222-222222222222" }),
        ]),
      },
    });

    await service.list({ includeDeleted: false, limit: 25 });

    expect(fakes.queryRaw).toHaveBeenCalledTimes(1);
    expect(fakes.discount.findMany).toHaveBeenCalledTimes(1);
  });

  it("paginates with a cursor, the same shape DiscountAdminService.list uses", async () => {
    const rows = Array.from({ length: 26 }, (_unused, index) =>
      row({ id: `id-${String(index)}` }),
    );
    const { service } = await buildService({ affiliate: { findMany: vi.fn(async () => rows) } });

    const page = await service.list({ includeDeleted: false, limit: 25 });

    expect(page.items).toHaveLength(25);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe("id-24");
  });
});

describe("AffiliateAdminService.update", () => {
  it("leaves an omitted field untouched", async () => {
    const { service, fakes } = await buildService();

    await service.update(AFFILIATE_ID, { name: "New Name" });

    expect(fakes.affiliate.update).toHaveBeenCalledWith({
      where: { id: AFFILIATE_ID },
      data: { name: "New Name" },
    });
  });

  it("404s an update to an affiliate that does not exist", async () => {
    const { service } = await buildService({ affiliate: { findUnique: vi.fn(async () => null) } });

    await expect(service.update(AFFILIATE_ID, { name: "New Name" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe("AffiliateAdminService.softDelete", () => {
  it("soft-deletes rather than removing the row", async () => {
    const { service, fakes } = await buildService();

    await service.softDelete(AFFILIATE_ID);

    const call = fakes.affiliate.updateMany.mock.calls[0]?.[0] as
      | { where: unknown; data: { deletedAt: unknown } }
      | undefined;
    expect(call?.where).toEqual({ id: AFFILIATE_ID, deletedAt: null });
    expect(call?.data.deletedAt).toBeInstanceOf(Date);
  });

  it("404s deleting an affiliate that is already gone, rather than pretending it worked", async () => {
    const { service } = await buildService({
      affiliate: { updateMany: vi.fn(async () => ({ count: 0 })) },
    });

    await expect(service.softDelete(AFFILIATE_ID)).rejects.toBeInstanceOf(NotFoundException);
  });
});
