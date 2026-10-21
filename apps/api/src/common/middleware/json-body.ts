import { BadRequestException } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

import { createRawBodyMiddleware } from "./raw-body";

interface ParsedBodyCarrier {
  rawBody?: Buffer;
  body?: unknown;
  _body?: boolean;
}

/**
 * A JSON body parser with its OWN size limit, for a route that legitimately
 * needs more than the platform default (Nest's 100 kB).
 *
 * WHY: product descriptions are full HTML (styles, video, inline CSS) of up to
 * 200 000 characters per locale, and a product save carries every locale — a
 * real page exceeds 100 kB and would otherwise fail with 413. Raising the
 * GLOBAL limit would widen every public route for one admin need, so this is
 * mounted on the admin products path only (see main.ts).
 *
 * It reads the bytes with the same bounded reader the webhooks use, parses
 * them, and marks the request parsed (`_body`), so Nest's own JSON parser —
 * registered later, in `app.init()` — skips it. Non-JSON requests pass through
 * untouched to the platform parsers.
 */
export function createJsonBodyMiddleware(options: {
  readonly maxBytes: number;
}): (request: Request, response: Response, next: NextFunction) => void {
  const readRaw = createRawBodyMiddleware({ maxBytes: options.maxBytes });

  return (request, response, next) => {
    const contentType = request.headers["content-type"] ?? "";
    if (!/^application\/(?:[\w.+-]+\+)?json\b/i.test(contentType)) {
      next();
      return;
    }

    readRaw(request, response, (error?: unknown) => {
      if (error !== undefined) {
        next(error);
        return;
      }
      const carrier: ParsedBodyCarrier = request;
      const raw = carrier.rawBody;
      delete carrier.rawBody;
      if (raw === undefined || raw.length === 0) {
        carrier.body = {};
        next();
        return;
      }
      try {
        carrier.body = JSON.parse(raw.toString("utf8")) as unknown;
        next();
      } catch {
        next(new BadRequestException("Malformed JSON body"));
      }
    });
  };
}
