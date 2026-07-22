import { beforeEach, describe, expect, it } from "vitest";
import {
  ConfigValidationError,
  loadServerConfig,
  parseServerEnv,
  redactedConfig,
  resetServerConfigCache,
} from "./load";

/** A minimal environment that passes validation. Tests override single keys off this. */
function validEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "development",
    DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
    DIRECT_DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
    JWT_ACCESS_SECRET: "a".repeat(32),
    TAGADA_API_KEY: "sk_crm_test_abc123def456ghi789",
    TAGADA_STORE_ID: "store_test_1",
    TAGADA_WEBHOOK_SECRET: "c".repeat(32),
    TAGADA_CHECKOUT_URL: "https://checkout.tagadapay.com",
    EMAIL_TRANSPORT: "smtp",
    SMTP_URL: "smtp://localhost:1025",
    EMAIL_FROM: "no-reply@example.com",
    S3_ENDPOINT: "http://localhost:9000",
    S3_BUCKET: "nexum-media",
    S3_ACCESS_KEY_ID: "key",
    S3_SECRET_ACCESS_KEY: "secret",
    CORS_ALLOWED_ORIGINS: "http://localhost:3000,http://localhost:3001",
    STOREFRONT_URL: "http://localhost:3000",
    DASHBOARD_URL: "http://localhost:3001",
    REVALIDATE_SIGNING_SECRET: "b".repeat(32),
    ...overrides,
  };
}

beforeEach(() => {
  resetServerConfigCache();
});

describe("parseServerEnv", () => {
  it("accepts a valid environment and applies defaults", () => {
    const config = parseServerEnv(validEnv());
    expect(config.PORT).toBe(3333);
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.JWT_ACCESS_TTL).toBe("15m");
    expect(config.ARGON2_MEMORY_KIB).toBe(19_456);
  });

  it("coerces numeric strings, since every env var arrives as a string", () => {
    const config = parseServerEnv(validEnv({ PORT: "8080" }));
    expect(config.PORT).toBe(8080);
    expect(typeof config.PORT).toBe("number");
  });

  it("splits CORS_ALLOWED_ORIGINS into a validated array", () => {
    const config = parseServerEnv(
      validEnv({ CORS_ALLOWED_ORIGINS: "https://a.com, https://b.com " }),
    );
    expect(config.CORS_ALLOWED_ORIGINS).toEqual(["https://a.com", "https://b.com"]);
  });

  it("throws ConfigValidationError when a required var is missing", () => {
    const env = validEnv();
    delete env["DATABASE_URL"];
    expect(() => parseServerEnv(env)).toThrow(ConfigValidationError);
  });

  it("reports EVERY problem at once, not just the first", () => {
    const env = validEnv();
    delete env["DATABASE_URL"];
    delete env["TAGADA_STORE_ID"];
    delete env["S3_BUCKET"];

    try {
      parseServerEnv(env);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError);
      if (!(error instanceof ConfigValidationError)) throw error;
      const paths = error.issues.map((issue) => issue.path);
      expect(paths).toContain("DATABASE_URL");
      expect(paths).toContain("TAGADA_STORE_ID");
      expect(paths).toContain("S3_BUCKET");
    }
  });

  it("names the offending variable in the message so the fix is obvious", () => {
    const env = validEnv();
    delete env["JWT_ACCESS_SECRET"];
    expect(() => parseServerEnv(env)).toThrow(/JWT_ACCESS_SECRET/);
  });

  it("NEVER echoes the offending value — errors reach log aggregators", () => {
    const env = validEnv({ JWT_ACCESS_SECRET: "too-short-and-secret" });
    try {
      parseServerEnv(env);
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(String(error)).not.toContain("too-short-and-secret");
    }
  });

  it("rejects a weak signing secret", () => {
    expect(() => parseServerEnv(validEnv({ JWT_ACCESS_SECRET: "secret" }))).toThrow(
      /at least 32 characters/,
    );
  });

  it("rejects a non-postgres DATABASE_URL", () => {
    expect(() =>
      parseServerEnv(validEnv({ DATABASE_URL: "mysql://localhost/db" })),
    ).toThrow(ConfigValidationError);
  });

  it("rejects argon2 parameters below the OWASP floor", () => {
    expect(() => parseServerEnv(validEnv({ ARGON2_MEMORY_KIB: "1024" }))).toThrow(
      ConfigValidationError,
    );
  });
});

describe("cross-field rules", () => {
  it("requires SMTP_URL when the transport is smtp", () => {
    const env = validEnv();
    delete env["SMTP_URL"];
    expect(() => parseServerEnv(env)).toThrow(/SMTP_URL/);
  });

  it("requires RESEND_API_KEY when the transport is resend", () => {
    expect(() => parseServerEnv(validEnv({ EMAIL_TRANSPORT: "resend" }))).toThrow(
      /RESEND_API_KEY/,
    );
  });

  it("refuses to boot production against a TagadaPay TEST key", () => {
    // A production build wired to a test key takes real orders that never
    // settle. It must fail at boot, not at the first customer's checkout.
    expect(() =>
      parseServerEnv(
        validEnv({
          NODE_ENV: "production",
          TAGADA_API_KEY: "sk_crm_test_abc123def456ghi789",
          EMAIL_TRANSPORT: "resend",
          RESEND_API_KEY: "re_live",
          TURNSTILE_SECRET_KEY: "ts",
          CORS_ALLOWED_ORIGINS: "https://nexumlabs.eu",
        }),
      ),
    ).toThrow(/TEST CRM key/);
  });

  it("refuses production with the TagadaPay boot check disabled", () => {
    // TAGADA_BOOT_CHECK=false exists so the stack can run locally without a
    // TagadaPay account. If it could reach production it would silently remove
    // the only check that proves the CRM key and store id are real before a
    // customer reaches checkout — so the escape hatch must fail closed.
    expect(() =>
      parseServerEnv(
        validEnv({
          NODE_ENV: "production",
          TAGADA_API_KEY: "sk_crm_live_abc123def456ghi789",
          TAGADA_BOOT_CHECK: "false",
          EMAIL_TRANSPORT: "resend",
          RESEND_API_KEY: "re_live",
          TURNSTILE_SECRET_KEY: "ts",
          CORS_ALLOWED_ORIGINS: "https://nexumlabs.eu",
        }),
      ),
    ).toThrow(/TAGADA_BOOT_CHECK/);
  });

  it('treats TAGADA_BOOT_CHECK="false" as false, not as a truthy string', () => {
    // The bug this locks out: `z.coerce.boolean()` is JavaScript truthiness, so
    // the non-empty string "false" coerces to `true` and the flag does the exact
    // opposite of what the operator wrote.
    expect(parseServerEnv(validEnv({ TAGADA_BOOT_CHECK: "false" })).TAGADA_BOOT_CHECK).toBe(
      false,
    );
    expect(parseServerEnv(validEnv({ TAGADA_BOOT_CHECK: "true" })).TAGADA_BOOT_CHECK).toBe(
      true,
    );
    // Absent means enabled: the safe default must not depend on the operator
    // remembering to set it.
    expect(parseServerEnv(validEnv({})).TAGADA_BOOT_CHECK).toBe(true);
  });

  it("refuses production with the local Mailpit transport", () => {
    expect(() =>
      parseServerEnv(
        validEnv({
          NODE_ENV: "production",
          TAGADA_API_KEY: "sk_crm_live_abc123def456ghi789",
          TURNSTILE_SECRET_KEY: "ts",
          CORS_ALLOWED_ORIGINS: "https://nexumlabs.eu",
        }),
      ),
    ).toThrow(/order confirmation/);
  });

  it("refuses a plaintext CORS origin in production", () => {
    expect(() =>
      parseServerEnv(
        validEnv({
          NODE_ENV: "production",
          TAGADA_API_KEY: "sk_crm_live_abc123def456ghi789",
          EMAIL_TRANSPORT: "resend",
          RESEND_API_KEY: "re_live",
          TURNSTILE_SECRET_KEY: "ts",
          CORS_ALLOWED_ORIGINS: "http://insecure.example.com",
        }),
      ),
    ).toThrow(/plaintext origin/);
  });

  it("refuses to boot production against a TagadaPay TEST CRM key", () => {
    expect(() =>
      parseServerEnv(
        validEnv({
          NODE_ENV: "production",
          EMAIL_TRANSPORT: "resend",
          RESEND_API_KEY: "re_live",
          TURNSTILE_SECRET_KEY: "ts",
          CORS_ALLOWED_ORIGINS: "https://nexumlabs.eu",
          TAGADA_API_KEY: "sk_crm_test_abc123def456ghi789",
        }),
      ),
    ).toThrow(/TagadaPay TEST CRM key/);
  });

  it("refuses a legacy UUID TagadaPay key in production — it has no live/test scope", () => {
    expect(() =>
      parseServerEnv(
        validEnv({
          NODE_ENV: "production",
          EMAIL_TRANSPORT: "resend",
          RESEND_API_KEY: "re_live",
          TURNSTILE_SECRET_KEY: "ts",
          CORS_ALLOWED_ORIGINS: "https://nexumlabs.eu",
          // Accepted by the TagadaPay API, so the prefix check above cannot see
          // through it. Fails closed instead.
          TAGADA_API_KEY: "3f1c8a92-77d4-4b1e-9a3c-2e5d6b0f4a17",
        }),
      ),
    ).toThrow(/no live\/test discriminator/);
  });

  it("accepts a legacy UUID TagadaPay key OUTSIDE production", () => {
    // Development and CI must not be locked out of a key the API honours.
    const config = parseServerEnv(
      validEnv({ TAGADA_API_KEY: "3f1c8a92-77d4-4b1e-9a3c-2e5d6b0f4a17" }),
    );
    expect(config.TAGADA_API_KEY).toBe("3f1c8a92-77d4-4b1e-9a3c-2e5d6b0f4a17");
  });

  it("applies the documented TAGADA_BASE_URL default", () => {
    const config = parseServerEnv(validEnv());
    expect(config.TAGADA_BASE_URL).toBe("https://api.tagada.io/api/public/v1");
  });

  it("rejects a weak TAGADA_WEBHOOK_SECRET — it is the only forgery defence", () => {
    // The CRM HMAC signs the raw body alone, with no timestamp, so this secret
    // is the entire barrier to a forged "order paid" notification.
    expect(() =>
      parseServerEnv(validEnv({ TAGADA_WEBHOOK_SECRET: "short" })),
    ).toThrow(/at least 32 characters/);
  });

  it("accepts a fully-configured production environment", () => {
    const config = parseServerEnv(
      validEnv({
        NODE_ENV: "production",
        TAGADA_API_KEY: "sk_crm_live_abc123def456ghi789",
        EMAIL_TRANSPORT: "resend",
        RESEND_API_KEY: "re_live",
        TURNSTILE_SECRET_KEY: "ts",
        CORS_ALLOWED_ORIGINS: "https://nexumlabs.eu",
      }),
    );
    expect(config.NODE_ENV).toBe("production");
  });
});

describe("loadServerConfig", () => {
  it("memoises so repeated reads see one consistent snapshot", () => {
    const env = validEnv();
    const first = loadServerConfig(env);
    const second = loadServerConfig(validEnv({ PORT: "9999" }));
    expect(second).toBe(first);
    expect(second.PORT).toBe(3333);
  });
});

describe("redactedConfig", () => {
  it("includes safe operational keys", () => {
    const redacted = redactedConfig(parseServerEnv(validEnv()));
    expect(redacted["PORT"]).toBe(3333);
    expect(redacted["NODE_ENV"]).toBe("development");
    // Identifiers and endpoints are operationally useful and carry no secret.
    expect(redacted["TAGADA_STORE_ID"]).toBe("store_test_1");
    expect(redacted["TAGADA_BASE_URL"]).toBe("https://api.tagada.io/api/public/v1");
  });

  it("omits every secret — allowlist, so new secrets are excluded by default", () => {
    const redacted = redactedConfig(parseServerEnv(validEnv()));
    for (const secretKey of [
      "JWT_ACCESS_SECRET",
      "DATABASE_URL",
      "DIRECT_DATABASE_URL",
      "S3_SECRET_ACCESS_KEY",
      "REVALIDATE_SIGNING_SECRET",
      "RESEND_API_KEY",
      "TAGADA_API_KEY",
      "TAGADA_WEBHOOK_SECRET",
    ]) {
      expect(redacted).not.toHaveProperty(secretKey);
    }
  });
});
