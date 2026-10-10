import "reflect-metadata";
import { NotFoundException, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { createLogger } from "@nexum/observability";
import { httpServerOf } from "@nexum/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AllExceptionsFilter } from "../../common/filters/all-exceptions.filter";
import { ThrottleGuard } from "../throttler/throttle.guard";
import { CertificatesController } from "./certificates.controller";
import { CertificatesService } from "./certificates.service";

const ID = "11111111-1111-4111-8111-111111111111";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

let app: INestApplication;
const listPublic = vi.fn(async () => []);
const publicFile = vi.fn(async () => ({ bytes: PNG, contentType: "image/png" as const }));
const publicPreview = vi.fn(async () => ({ bytes: PNG, contentType: "image/webp" }));

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [CertificatesController],
    providers: [{ provide: CertificatesService, useValue: { listPublic, publicFile, publicPreview } }],
  })
    .overrideGuard(ThrottleGuard)
    .useValue({ canActivate: () => true })
    .compile();
  app = moduleRef.createNestApplication();
  app.useGlobalFilters(
    new AllExceptionsFilter(
      createLogger({ level: "silent", nodeEnv: "test", serviceName: "certificates-test" }),
      false,
    ),
  );
  await app.init();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  listPublic.mockClear();
  publicFile.mockClear();
});

function getFile(path: string) {
  return request(httpServerOf(app))
    .get(path)
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => done(null, Buffer.concat(chunks)));
    });
}

describe("GET /certificates", () => {
  it("wraps the published list", async () => {
    const response = await request(httpServerOf(app)).get("/certificates");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [] });
  });
});

describe("GET /certificates/:id/file", () => {
  it("serves the bytes inline with the stored type", async () => {
    const response = await getFile(`/certificates/${ID}/file`);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("image/png");
    expect(response.headers["content-disposition"]).toBe(`inline; filename="certificado-${ID}.png"`);
    expect(Array.from(response.body as Buffer)).toEqual(Array.from(PNG));
  });

  it("serves an attachment for the download button", async () => {
    const response = await getFile(`/certificates/${ID}/file?download=1`);

    expect(response.headers["content-disposition"]).toBe(`attachment; filename="certificado-${ID}.png"`);
  });

  it("404s a hidden certificate without caching the 404", async () => {
    publicFile.mockRejectedValueOnce(new NotFoundException("Certificate not found"));

    const response = await request(httpServerOf(app)).get(`/certificates/${ID}/file`);

    expect(response.status).toBe(404);
    expect(response.headers["cache-control"]).not.toBe("public, max-age=300");
  });

  it("400s a malformed id without calling the service", async () => {
    const response = await request(httpServerOf(app)).get("/certificates/not-a-uuid/file");

    expect(response.status).toBe(400);
    expect(publicFile).not.toHaveBeenCalled();
  });
});

describe("GET /certificates/:id/preview", () => {
  it("serves the preview image, displayable from the storefront's host", async () => {
    const response = await getFile(`/certificates/${ID}/preview`);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("image/webp");
    expect(response.headers["cache-control"]).toBe("public, max-age=300");
    // same-origin (the global default) would make the browser refuse the <img>.
    expect(response.headers["cross-origin-resource-policy"]).toBe("same-site");
  });
});

describe("GET /certificates/:id/file — resource policy", () => {
  it("is displayable from the storefront's host too (image documents in the viewer)", async () => {
    const response = await getFile(`/certificates/${ID}/file`);

    expect(response.headers["cross-origin-resource-policy"]).toBe("same-site");
  });
});
