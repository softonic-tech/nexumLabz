import { describe, expect, it } from "vitest";

import { parseArgs } from "./register-webhook.script";

/**
 * The bootstrap script talks to a live payment provider, so the only part with a
 * unit test is the part that decides WHAT it will talk to. `parseArgs` is
 * exported precisely so this suite exists without the module ever opening a
 * connection — and importing it here is also the assertion that it does not run
 * on import.
 */
describe("register-webhook parseArgs", () => {
  it("accepts an https url", () => {
    expect(parseArgs(["--url", "https://api.example.com/v1/webhooks/tagada"])).toEqual({
      url: "https://api.example.com/v1/webhooks/tagada",
      deleteId: null,
    });
  });

  it("REFUSES http — a signature proves authorship, not confidentiality", () => {
    expect(() => parseArgs(["--url", "http://api.example.com/v1/webhooks/tagada"])).toThrow(
      /https/,
    );
  });

  it("refuses a value that is not a url at all", () => {
    expect(() => parseArgs(["--url", "api.example.com/webhooks"])).toThrow(/valid URL/);
  });

  it("refuses to run with no url", () => {
    expect(() => parseArgs([])).toThrow(/Missing --url/);
  });

  it("rejects an unknown flag rather than ignoring it", () => {
    // A silently-ignored `--ur1` would register nothing and report success, or
    // register the wrong endpoint. Neither is discoverable from the output.
    expect(() => parseArgs(["--ur1", "https://api.example.com"])).toThrow(/Unknown argument/);
  });

  it("rejects a flag with no value", () => {
    expect(() => parseArgs(["--url"])).toThrow(/requires a value/);
    expect(() => parseArgs(["--delete"])).toThrow(/requires a webhook id/);
  });

  it("takes a delete id without requiring a url", () => {
    expect(parseArgs(["--delete", "wh_123"])).toEqual({ url: "", deleteId: "wh_123" });
  });
});
