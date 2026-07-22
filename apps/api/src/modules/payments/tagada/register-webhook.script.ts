/**
 * TagadaPay webhook endpoint bootstrap. A ONE-OFF operator action, never
 * request-path code.
 *
 * Run with:
 *
 *     pnpm tagada:register-webhook -- --url https://api.example.com/v1/webhooks/tagada
 *     pnpm tagada:register-webhook -- --url … --delete <webhookId>
 *
 * WHY THIS FILE HAS TO EXIST. `TAGADA_WEBHOOK_SECRET` is a required, fail-fast
 * boot variable, and the ONLY place its value comes from is `Webhook.secret` on
 * the response to `webhooks.create()` (contract §10.1). Without this script the
 * three registration methods on `TagadaGateway` have no caller in shipped code,
 * and the integration cannot be stood up against a real store by anything in
 * this repository — the API refuses to boot without a secret that nothing can
 * mint.
 *
 * ================================================================
 * IT DELIBERATELY DOES NOT CALL `loadServerConfig()`. READ WHY.
 * ================================================================
 *
 * `loadServerConfig()` validates the WHOLE environment and exits the process
 * when anything is missing — including `TAGADA_WEBHOOK_SECRET`, which is the
 * value this script exists to produce. Using it here would make the bootstrap
 * require its own output. So this script validates, with zod, exactly the three
 * variables it needs and nothing else. That is not a loophole in "all config
 * flows through libs/config": it is the one call site that provably cannot, and
 * it is still validated at the boundary rather than read raw.
 *
 * ================================================================
 * IT PRINTS A SECRET TO STDOUT, AND NEVER TO THE LOGGER.
 * ================================================================
 *
 * `Webhook.secret` is written with `process.stdout.write`, not through the
 * logger — the logger redacts `tagadaWebhookSecret` by path, and a value routed
 * through a shipping-log pipeline is a value in a log aggregator forever. The
 * operator copies it from their terminal into the secret store. Do not "improve"
 * this by logging the response object.
 *
 * IDEMPOTENT BY DEFAULT. It lists the store's existing endpoints first and
 * REFUSES to create a second one for a URL that is already registered — two
 * endpoints on one URL means every delivery arrives twice, signed with two
 * different secrets, and only one of them verifies. The existing endpoint's
 * secret is reprinted instead, which is also how you recover a secret you lost.
 */

import { createLogger } from "@nexum/observability";
import type { Webhook, WebhookEventType } from "@tagadapay/node-sdk";
import { z } from "zod";

import { LiveTagadaGateway, type TagadaGatewayConfig } from "./live-tagada.gateway";
import { HANDLED_EVENT_TYPES } from "../webhook/tagada-webhook.schemas";

/**
 * The event types this system acts on, as the SDK's own union.
 *
 * DERIVED FROM `HANDLED_EVENT_TYPES`, never retyped. Registering for an event
 * the service has no handler for is harmless noise; registering for FEWER than
 * the service handles is an order that never leaves AWAITING_PAYMENT because the
 * notification was never subscribed to. One list, one source.
 *
 * The `satisfies` is the check: every string in `HANDLED_EVENT_TYPES` must be a
 * real `WebhookEventType`, or this file does not compile. The SDK also validates
 * the list server-side and throws a BARE `Error` (not a `TagadaError`) for an
 * unknown member, which is a runtime failure we would rather have at build time.
 */
const SUBSCRIBED_EVENT_TYPES = [
  ...HANDLED_EVENT_TYPES,
] satisfies readonly WebhookEventType[];

/**
 * Only what this script reads. See the header for why it is not `ServerEnv`.
 *
 * `TAGADA_BASE_URL` carries the SDK's documented default so a sandbox run needs
 * one variable overridden rather than all three set.
 */
const scriptEnvSchema = z
  .object({
    TAGADA_API_KEY: z.string().min(20),
    TAGADA_STORE_ID: z.string().min(1),
    TAGADA_BASE_URL: z.string().url().default("https://api.tagada.io/api/public/v1"),
  })
  .strict();

interface ScriptArgs {
  readonly url: string;
  /** When set, delete this endpoint id and do nothing else. */
  readonly deleteId: string | null;
}

/**
 * Minimal flag parsing — `--url <value>`, `--delete <id>`.
 *
 * Hand-rolled rather than pulled from a dependency: this is a two-flag operator
 * script, and a CLI framework in the API's dependency graph to parse two flags
 * is a worse trade than twenty lines. Unknown flags are a hard failure, not a
 * shrug, because a typo'd `--ur1` would otherwise register the wrong endpoint.
 */
export function parseArgs(argv: readonly string[]): ScriptArgs {
  let url: string | null = null;
  let deleteId: string | null = null;

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];

    switch (flag) {
      case "--url":
        if (value === undefined) {
          throw new Error("--url requires a value");
        }
        url = value;
        index += 1;
        break;

      case "--delete":
        if (value === undefined) {
          throw new Error("--delete requires a webhook id");
        }
        deleteId = value;
        index += 1;
        break;

      default:
        throw new Error(`Unknown argument: ${String(flag)}`);
    }
  }

  if (deleteId !== null) {
    // A delete does not need a URL, but requiring one anyway would be a trap of
    // its own: an operator who supplies both is deleting one endpoint, not
    // registering another.
    return { url: url ?? "", deleteId };
  }

  if (url === null) {
    throw new Error(
      "Missing --url. Pass the PUBLIC, HTTPS url of this API's webhook route, " +
        "including the /v1 prefix (e.g. https://api.example.com/v1/webhooks/tagada).",
    );
  }

  const parsed = z.string().url().safeParse(url);

  if (!parsed.success) {
    throw new Error(`--url is not a valid URL: ${url}`);
  }

  if (!parsed.data.startsWith("https://")) {
    // TagadaPay would happily POST a signed body over plaintext. The signature
    // proves authorship, not confidentiality, and the body carries an order and
    // payment identifier.
    throw new Error("--url must be https:// — a webhook endpoint is not served over http");
  }

  return { url: parsed.data, deleteId: null };
}

/** Everything printed for the operator, assembled in one place. */
function report(lines: readonly string[]): void {
  process.stdout.write(`${lines.join("\n")}\n`);
}

function describeEndpoint(webhook: Webhook): readonly string[] {
  return [
    `  id         : ${webhook.id}`,
    `  url        : ${webhook.url}`,
    `  enabled    : ${String(webhook.enabled)}`,
    `  eventTypes : ${webhook.eventTypes.join(", ")}`,
  ];
}

export async function main(argv: readonly string[]): Promise<void> {
  const args = parseArgs(argv);
  const env = scriptEnvSchema.parse({
    TAGADA_API_KEY: process.env["TAGADA_API_KEY"],
    TAGADA_STORE_ID: process.env["TAGADA_STORE_ID"],
    ...(process.env["TAGADA_BASE_URL"] === undefined
      ? {}
      : { TAGADA_BASE_URL: process.env["TAGADA_BASE_URL"] }),
  });

  const config: TagadaGatewayConfig = {
    TAGADA_API_KEY: env.TAGADA_API_KEY,
    TAGADA_STORE_ID: env.TAGADA_STORE_ID,
    TAGADA_BASE_URL: env.TAGADA_BASE_URL,
    // Always TRUE here, and never read from the environment. This script's whole
    // job is to talk to the CRM plane, so unverified credentials are useless to
    // it — and a developer running it with TAGADA_BOOT_CHECK=false left over from
    // local API work would otherwise get an opaque failure inside webhooks.create
    // instead of the boot check's explicit "store unreachable" message.
    // `onModuleInit` is not invoked here anyway; this documents the intent.
    TAGADA_BOOT_CHECK: true,
  };

  // Through the gateway, not through a bare `new Tagada(...)`. The port's
  // auditability property — "every outbound TagadaPay call this codebase can
  // make is listed in one file" — is only true if the bootstrap obeys it too.
  const gateway = new LiveTagadaGateway(
    config,
    createLogger({ level: "info", nodeEnv: "script", serviceName: "tagada-bootstrap" }),
  );

  if (args.deleteId !== null) {
    const result = await gateway.deleteWebhookEndpoint(args.deleteId);
    report([
      "",
      `Deleted webhook endpoint ${result.id} (success: ${String(result.success)}).`,
      "",
      "Any TAGADA_WEBHOOK_SECRET issued for it is now dead. Rotate the deployed",
      "value before the next deploy, or every delivery will fail signature checks.",
      "",
    ]);
    return;
  }

  const existing = await gateway.listWebhookEndpoints(env.TAGADA_STORE_ID);
  const alreadyRegistered = existing.find((webhook) => webhook.url === args.url);

  if (alreadyRegistered !== undefined) {
    report([
      "",
      "This URL is ALREADY registered. Not creating a second endpoint — two",
      "endpoints on one URL deliver every event twice under two different",
      "secrets, and only one of them verifies.",
      "",
      ...describeEndpoint(alreadyRegistered),
      "",
      "  TAGADA_WEBHOOK_SECRET=" + alreadyRegistered.secret,
      "",
      "  (Printed to stdout, never to the logger. Copy it into the secret store",
      "   for this environment and clear your scrollback.)",
      "",
    ]);
    return;
  }

  const created = await gateway.createWebhookEndpoint({
    storeId: env.TAGADA_STORE_ID,
    url: args.url,
    eventTypes: [...SUBSCRIBED_EVENT_TYPES],
    description: "Nexum Labs API — CRM webhook",
  });

  report([
    "",
    "Webhook endpoint registered.",
    "",
    ...describeEndpoint(created),
    "",
    "  TAGADA_WEBHOOK_SECRET=" + created.secret,
    "",
    "  STAGING MUST HAVE ITS OWN SIGNING SECRET. Reusing production's means a",
    "  captured staging delivery verifies against production. Run this script",
    "  once per environment.",
    "",
    "  The value above is shown ONCE here and is never logged. Copy it into the",
    "  secret store for this environment now.",
    "",
  ]);
}

/**
 * Only run when EXECUTED, never when imported.
 *
 * `parseArgs` is unit-tested, and a module that starts talking to a payment
 * provider the moment a test imports it is the same defect `api-paths.ts` exists
 * to avoid in `main.ts`.
 */
if (process.argv[1] !== undefined && process.argv[1].includes("register-webhook.script")) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(
      `\nWebhook registration failed: ${
        error instanceof Error ? error.message : String(error)
      }\n`,
    );
    process.exitCode = 1;
  });
}
