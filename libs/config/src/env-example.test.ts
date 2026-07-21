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
});
