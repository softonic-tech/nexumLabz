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

/**
 * A bare UUID, which TagadaPay still accepts as a legacy CRM key. It encodes no
 * live/test scope, so production refuses it outright.
 */
const LEGACY_UUID_KEY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

    // --- TagadaPay -----------------------------------------------------------
    //
    // The former STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET / STRIPE_API_VERSION
    // block is DELETED, not commented out, and it is deleted in the same change
    // that removed `apps/api/src/modules/payments/stripe/**`. Keeping required
    // variables for an adapter that no longer exists means every deployment
    // must keep supplying a Stripe secret to boot a system that cannot reach
    // Stripe — an operator would reasonably conclude the key is live and rotate
    // it on a schedule, forever.
    /**
     * CRM API key. NO PREFIX CHECK: the SDK README documents `sk_crm_live_…` /
     * `sk_crm_test_…` but adds "legacy UUID accepted", so `startsWith("sk_crm_")`
     * would reject a key the API honours. The live/test discriminator is
     * enforced in the production guard below instead, where it can fail closed
     * without locking anyone out of development.
     */
    TAGADA_API_KEY: z.string().min(20),
    TAGADA_STORE_ID: z.string().min(1),
    /**
     * The CRM webhook endpoint secret, as returned by `webhooks.create()` in
     * `Webhook.secret`. No prefix is documented for this plane — `whsec_`
     * belongs to the PROCESSING plane and asserting it here would reject a
     * valid CRM secret.
     *
     * The CRM HMAC covers the raw body ALONE — no timestamp is bound into the
     * signed material — so this secret is the only thing standing between an
     * attacker and a forged "order paid" notification. Hence the 32-char floor.
     */
    TAGADA_WEBHOOK_SECRET: secret("TAGADA_WEBHOOK_SECRET"),
    /** Hosted checkout origin, passed as `checkoutUrl` on every session. */
    TAGADA_CHECKOUT_URL: z.string().url(),
    /** SDK default. Overridable for sandbox. */
    TAGADA_BASE_URL: z.string().url().default("https://api.tagada.io/api/public/v1"),
    /**
     * Whether `LiveTagadaGateway.onModuleInit` proves the credentials and store
     * id are real before the API serves traffic.
     *
     * DEFAULTS ON, and the production guard below REFUSES to let it be turned
     * off. It exists solely so the stack can be booted locally without a
     * TagadaPay account — without it, `pnpm start:api` is impossible for anyone
     * who has not been issued credentials, which is every new contributor and
     * every CI job.
     *
     * `z.coerce.boolean()` is deliberately NOT used: it is JavaScript truthiness,
     * so the string "false" coerces to `true` and the flag silently does the
     * opposite of what the operator wrote.
     */
    /**
     * Whether a real payment provider is engaged at checkout.
     *
     * "false" is DEMO MODE: checkout skips TagadaPay entirely, settles the order
     * locally as PAID and returns the customer to the ordinary processing screen.
     * It exists so the whole shop — catalogue, cart, orders, confirmation emails,
     * invoices, returns, metrics — can be shown working before any payment
     * credentials exist.
     *
     * PRODUCTION REFUSES IT (see the guard below). A deployment that took real
     * card details and marked orders paid without charging anyone would be
     * fraud, so the flag cannot reach one — the same containment
     * `TAGADA_BOOT_CHECK` uses.
     *
     * `z.coerce.boolean()` is deliberately NOT used: it is JavaScript
     * truthiness, so the string "false" coerces to `true` and the flag would do
     * the exact opposite of what the operator wrote.
     */
    PAYMENTS_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),

    TAGADA_BOOT_CHECK: z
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
      // A production build wired to a TEST key takes real orders that never
      // settle. Catch it at boot, not at the first refund request.
      if (env.TAGADA_API_KEY.startsWith("sk_crm_test_")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["TAGADA_API_KEY"],
          message: "Refusing to boot production with a TagadaPay TEST CRM key",
        });
      }

      // A legacy UUID key is accepted by the TagadaPay API but carries NO
      // live/test discriminator, so the check above cannot see through it. Fail
      // closed rather than hope: production must use an explicitly-scoped
      // `sk_crm_live_` key.
      if (LEGACY_UUID_KEY.test(env.TAGADA_API_KEY)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["TAGADA_API_KEY"],
          message:
            "A legacy UUID TagadaPay key carries no live/test discriminator and cannot be " +
            "verified as a live key. Rotate to an sk_crm_live_ key before production.",
        });
      }

      // The boot check is the only thing that proves the CRM key and store id
      // are real before a customer reaches checkout. Disabling it in production
      // moves that discovery to the first payment, which is precisely the
      // failure the check exists to prevent.
      if (!env.PAYMENTS_ENABLED) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["PAYMENTS_ENABLED"],
          message:
            'PAYMENTS_ENABLED cannot be "false" in production: checkout would mark orders PAID without taking any money',
        });
      }

      if (!env.TAGADA_BOOT_CHECK) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["TAGADA_BOOT_CHECK"],
          message:
            'TAGADA_BOOT_CHECK cannot be "false" in production: it is the only check that proves the CRM key and store id are real before the first customer checkout',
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
