import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { NextFunction, Request, Response } from "express";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createJsonBodyMiddleware } from "./json-body";

/**
 * A bare HTTP server running only this middleware, then echoing what it
 * produced: the parsed body, or the error's status.
 */
const middleware = createJsonBodyMiddleware({ maxBytes: 1024 });
const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  const next: NextFunction = (error?: unknown) => {
    const status = error instanceof HttpException ? error.getStatus() : 200;
    const carrier = req as IncomingMessage & { body?: unknown; _body?: boolean };
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ body: carrier.body ?? null, parsed: carrier._body === true }));
  };
  middleware(req as unknown as Request, res as unknown as Response, next);
});
let base = "";

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function post(body: string, contentType = "application/json") {
  const res = await fetch(base, { method: "POST", headers: { "content-type": contentType }, body });
  return { status: res.status, json: (await res.json()) as { body: unknown; parsed: boolean } };
}

describe("createJsonBodyMiddleware", () => {
  it("parses a JSON body and marks it parsed so the platform parser skips it", async () => {
    const result = await post(JSON.stringify({ description: "<style>a{}</style><video></video>" }));

    expect(result.status).toBe(200);
    expect(result.json).toEqual({ body: { description: "<style>a{}</style><video></video>" }, parsed: true });
  });

  it("refuses a body over its own limit with 413", async () => {
    const result = await post(JSON.stringify({ description: "x".repeat(2000) }));

    expect(result.status).toBe(413);
  });

  it("answers malformed JSON with 400", async () => {
    expect((await post("{not json")).status).toBe(400);
  });

  it("leaves non-JSON requests to the platform parsers", async () => {
    const result = await post("a=1", "application/x-www-form-urlencoded");

    expect(result.json.parsed).toBe(false);
  });
});
