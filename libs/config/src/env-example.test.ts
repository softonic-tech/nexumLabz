import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { serverEnvSchema } from "./schema";

/**
 * Guards the documentation against the code.
 *
 * `.env.example` is how an operator learns what to set. When a new required
 * variable is added to the schema and not to the example, the failure mode is a
 * deploy that crashes at boot with a message about a variable nobody has ever
 * heard of. This test turns that into a failing unit test at authoring time.
 */

const ENV_EXAMPLE = path.resolve(__dirname, "../../../.env.example");

function declaredKeys(): Set<string> {
  const contents = readFileSync(ENV_EXAMPLE, "utf8");
  return new Set(
    [...contents.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].flatMap((match) =>
      match[1] === undefined ? [] : [match[1]],
    ),
  );
}

/** The schema's own key list, so the test cannot drift from the schema either. */
function schemaKeys(): string[] {
  // `serverEnvSchema` is a ZodEffects (it has a superRefine), so unwrap to the
  // underlying object before reading its shape.
  const shape = serverEnvSchema.innerType().shape;
  return Object.keys(shape);
}

describe(".env.example", () => {
  it("documents every variable the server schema declares", () => {
    const declared = declaredKeys();
    const missing = schemaKeys().filter((key) => !declared.has(key));

    expect(
      missing,
      `.env.example is missing ${missing.length} variable(s) declared in libs/config/src/schema.ts. ` +
        `An undocumented required variable becomes a boot crash on deploy.`,
    ).toEqual([]);
  });

  it("contains no real-looking secrets", () => {
    const contents = readFileSync(ENV_EXAMPLE, "utf8");

    // Placeholders only. A live key committed here is a live key on GitHub.
    expect(contents).not.toMatch(/sk_live_/);
    expect(contents).not.toMatch(/rk_live_/);
    // `whsec_placeholder` is fine; a real signing secret is 32+ random chars.
    expect(contents).not.toMatch(/whsec_[A-Za-z0-9]{32,}/);
  });

  it("contains no real-looking TagadaPay credentials", () => {
    const contents = readFileSync(ENV_EXAMPLE, "utf8");

    // A LIVE CRM key, in any form. `sk_crm_test_placeholder` is fine; the live
    // prefix never belongs in a file that is committed.
    expect(contents).not.toMatch(/sk_crm_live_/);
    // The processing-plane live key, in case someone pastes the wrong plane's
    // credential in here.
    expect(contents).not.toMatch(/tp_sk_live_/);
    // A test key is allowed, but only as a visible placeholder. Anything with a
    // long random-looking tail is a real credential.
    expect(contents).not.toMatch(/sk_crm_test_[A-Za-z0-9]{24,}/);

    // TAGADA_API_KEY also accepts a bare legacy UUID, which no pattern above
    // would catch: a committed UUID key looks exactly like a placeholder.
    // Assert the declared value is not UUID-shaped.
    const apiKey = /^TAGADA_API_KEY=(.*)$/m.exec(contents)?.[1] ?? "";
    expect(apiKey).not.toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    // The webhook secret has a 32-char floor in the schema, so a placeholder
    // must be long enough to be copy-pasteable AND obviously not entropy.
    const webhookSecret = /^TAGADA_WEBHOOK_SECRET=(.*)$/m.exec(contents)?.[1] ?? "";
    expect(webhookSecret.length).toBeGreaterThanOrEqual(32);
    expect(webhookSecret).toMatch(/change_me/);
  });
});
