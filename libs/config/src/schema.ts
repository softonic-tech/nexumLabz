import { z } from "zod";

/**
 * The complete environment contract for apps/api and apps/worker.
 *
 * Every variable the server processes read is declared HERE and nowhere else.
 * The rule this enforces (spec rule 4) is that the API can never boot in a
 * half-configured state: validation runs before `listen()`, and a missing
 * DATABASE_URL is a startup crash with a clear message rather than a 500 on the
 * first request that happens to touch the database.
 *
 * This replaces the old lazy pattern in the storefront's wp clients, which read
 * `process.env` inline and threw per-request.
 */

/** Comma-separated list -> string[]. Used for CORS origins. */
const csvList = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0),
  )
  .pipe(z.array(z.string().url()).min(1));

/** "15m" / "30d" / "3600s" — a duration string the JWT signer understands. */
const durationString = z
  .string()
  .regex(/^\d+[smhd]$/, 'Duration must look like "15m", "24h" or "30d"');

/**
 * Secrets carry a minimum length. A 32-byte HS512 signing key is the floor at
 * which the signature is worth anything; accepting "secret" in production is
 * how a forged admin token happens.
 */
const secret = (name: string) =>
  z.string().min(32, `${name} must be at least 32 characters of high-entropy random data`);

export const nodeEnvSchema = z.enum(["development", "test", "production"]);
export type NodeEnv = z.infer<typeof nodeEnvSchema>;

export const serverEnvSchema = z
  .object({
    NODE_ENV: nodeEnvSchema.default("development"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3333),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),

    // --- Database ----------------------------------------------------------
    DATABASE_URL: z.string().url().startsWith("postgres"),
    /** Unpooled connection. Migrations must not run through PgBouncer. */
    DIRECT_DATABASE_URL: z.string().url().startsWith("postgres"),

    // --- Auth --------------------------------------------------------------
    JWT_ACCESS_SECRET: secret("JWT_ACCESS_SECRET"),
    JWT_ACCESS_TTL: durationString.default("15m"),
    REFRESH_TOKEN_TTL: durationString.default("30d"),
    /**
     * argon2id parameters. Defaults are the OWASP-recommended floor
     * (19 MiB, t=2). Lowering them below this in production silently weakens
     * every stored password, so the schema enforces the minimum.
     */
    ARGON2_MEMORY_KIB: z.coerce.number().int().min(19_456).default(19_456),
    ARGON2_TIME_COST: z.coerce.number().int().min(2).default(2),

    // --- Whop ---------------------------------------------------------------
    //
    // The former `TAGADA_*` block is DELETED, not commented out, and it is deleted
    // in the same change that removed `apps/api/src/modules/payments/tagada/**`.
    // Keeping required variables for an adapter that no longer exists means
    // every deployment must keep supplying a TagadaPay secret to boot a system
    // that cannot reach TagadaPay — an operator would reasonably conclude the
    // key is live and rotate it on a schedule, forever.
    /**
     * Whop API key. NO PREFIX CHECK: Whop issues several credential types and
     * the docs do not commit to a single stable prefix for server keys, so
     * asserting one would reject a key the API honours. Length is the only
     * shape assertion that is safe to make here.
     */
    WHOP_API_KEY: z.string().min(20),
    /** `biz_…`. The account every checkout configuration is created under. */
    WHOP_ACCOUNT_ID: z.string().startsWith("biz_"),
    /**
     * `prod_…`. The SINGLE Whop product every per-order plan hangs off.
     *
     * There is no catalog mirror. Whop takes our computed amount directly on
     * the checkout call, so a product exists here only because a plan must
     * belong to one — it is a container, not a representation of anything we
     * sell.
     */
    WHOP_PRODUCT_ID: z.string().startsWith("prod_"),
    /**
     * The webhook endpoint signing secret, copied from the Whop dashboard
     * (Developer -> Webhooks).
     *
     * `ws_` PREFIX IS REQUIRED, AND THE PREFIX IS PART OF THE KEY. Whop HMACs
     * with the literal bytes of the secret it issued, prefix included, so a
     * secret stored with `ws_` stripped derives a DIFFERENT key and every
     * delivery fails verification. Asserting the prefix here turns that into a
     * boot failure naming the variable, instead of a silent 100% webhook
     * rejection rate discovered when orders stop settling.
     *
     * This secret is the entire security boundary on the webhook route: without
     * it, anyone on the internet could POST `payment.succeeded` and mark any
     * order paid. Hence the 32-char floor `secret()` applies.
     */
    WHOP_WEBHOOK_SECRET: secret("WHOP_WEBHOOK_SECRET").startsWith("ws_"),
    /** SDK default. Overridable for sandbox. */
    WHOP_BASE_URL: z.string().url().default("https://api.whop.com/api/v1"),
    /**
     * The dated API version every request is pinned to.
     *
     * REQUIRED, NOT DEFAULTED. Whop versions its payload shapes by date, and
     * the webhook body our settlement check reads (`PaymentLegacy`) is one of
     * them. A default here would mean the pin silently moves whenever this file
     * is edited; an explicit value per environment means upgrading is a
     * deliberate act with a diff.
     */
    WHOP_API_VERSION_DATE: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
      message: "WHOP_API_VERSION_DATE must be a YYYY-MM-DD Whop API version date",
    }),
    /**
     * Whether a real payment provider is engaged at checkout.
     *
     * "false" is DEMO MODE: checkout skips Whop entirely, settles the order
     * locally as PAID and returns the customer to the ordinary processing screen.
     * It exists so the whole shop — catalogue, cart, orders, confirmation emails,
     * invoices, returns, metrics — can be shown working before any payment
     * credentials exist.
     *
     * PRODUCTION REFUSES IT (see the guard below). A deployment that took real
     * card details and marked orders paid without charging anyone would be
     * fraud, so the flag cannot reach one — the same containment
     * `WHOP_BOOT_CHECK` uses.
     *
     * `z.coerce.boolean()` is deliberately NOT used: it is JavaScript
     * truthiness, so the string "false" coerces to `true` and the flag would do
     * the exact opposite of what the operator wrote.
     */
    PAYMENTS_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),

    /**
     * Whether `LiveWhopGateway.onModuleInit` proves the credentials are real
     * before the API serves traffic.
     *
     * DEFAULTS ON, and the production guard below REFUSES to let it be turned
     * off. It exists solely so the stack can be booted locally without a Whop
     * account — without it, `pnpm start:api` is impossible for anyone who has
     * not been issued credentials, which is every new contributor and every CI
     * job.
     *
     * `z.coerce.boolean()` is deliberately NOT used, for the same reason as
     * PAYMENTS_ENABLED above.
     */
    WHOP_BOOT_CHECK: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),

    // --- Email -------------------------------------------------------------
    EMAIL_TRANSPORT: z.enum(["resend", "smtp"]).default("smtp"),
    RESEND_API_KEY: z.string().optional(),
    /**
     * Svix signing secret for the Resend webhook (`whsec_…`).
     *
     * OPTIONAL rather than required-with-resend, deliberately: sending mail and
     * receiving delivery events are separately useful, and a deployment that has
     * not registered an endpoint yet should still be able to send. The webhook
     * route refuses every delivery with 503 while this is unset, and the admin
     * email log marks rows "awaiting provider", so the missing half is visible
     * rather than silent.
     *
     * Without it, `email_event.status` never advances past SENT — DELIVERED,
     * BOUNCED and COMPLAINED are only ever reported out of band by the provider.
     */
    RESEND_WEBHOOK_SECRET: z.string().min(32).optional(),
    EMAIL_FROM: z.string().email(),
    SMTP_URL: z.string().url().optional(),

    // --- Object storage ----------------------------------------------------
    S3_ENDPOINT: z.string().url(),
    S3_BUCKET: z.string().min(1),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),

    // --- Origins -----------------------------------------------------------
    CORS_ALLOWED_ORIGINS: csvList,
    STOREFRONT_URL: z.string().url(),
    DASHBOARD_URL: z.string().url(),

    // --- Misc --------------------------------------------------------------
    /** Signed-header replacement for the leaky ?secret= query-string pattern. */
    REVALIDATE_SIGNING_SECRET: secret("REVALIDATE_SIGNING_SECRET"),
    TURNSTILE_SECRET_KEY: z.string().optional(),
    SENTRY_DSN: z.string().url().optional(),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
  })
  .superRefine((env, ctx) => {
    // Cross-field rules. These are the constraints that a per-field schema
    // cannot express but that WILL take the system down if violated.

    if (env.EMAIL_TRANSPORT === "resend" && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["RESEND_API_KEY"],
        message: 'RESEND_API_KEY is required when EMAIL_TRANSPORT is "resend"',
      });
    }

    if (env.EMAIL_TRANSPORT === "smtp" && !env.SMTP_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SMTP_URL"],
        message: 'SMTP_URL is required when EMAIL_TRANSPORT is "smtp"',
      });
    }

    if (env.NODE_ENV === "production") {
      if (!env.PAYMENTS_ENABLED) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["PAYMENTS_ENABLED"],
          message:
            'PAYMENTS_ENABLED cannot be "false" in production: checkout would mark orders PAID without taking any money',
        });
      }

      // The boot check is the only thing that proves the Whop credentials are
      // real before a customer reaches checkout. Disabling it in production
      // moves that discovery to the first payment, which is precisely the
      // failure the check exists to prevent.
      if (!env.WHOP_BOOT_CHECK) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["WHOP_BOOT_CHECK"],
          message:
            'WHOP_BOOT_CHECK cannot be "false" in production: it is the only check that proves the Whop credentials are real before the first customer checkout',
        });
      }

      if (env.EMAIL_TRANSPORT !== "resend") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["EMAIL_TRANSPORT"],
          message:
            'Production must use EMAIL_TRANSPORT="resend"; smtp points at the local Mailpit catcher, so no customer would ever receive an order confirmation',
        });
      }

      if (!env.TURNSTILE_SECRET_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["TURNSTILE_SECRET_KEY"],
          message:
            "TURNSTILE_SECRET_KEY is required in production; register and contact endpoints are otherwise unprotected against bots",
        });
      }

      for (const origin of env.CORS_ALLOWED_ORIGINS) {
        if (origin.startsWith("http://")) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["CORS_ALLOWED_ORIGINS"],
            message: `Refusing a plaintext origin in production: ${origin}. Session cookies are Secure and would never be sent.`,
          });
        }
      }
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;
