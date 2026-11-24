import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { gtmHeadScript } from "./google-consent";

/** A dataLayer entry as gtag.js reads a command: an Arguments object. */
function isArguments(value: unknown): value is IArguments {
  return Object.prototype.toString.call(value) === "[object Arguments]";
}

/** The consent commands on the dataLayer, as plain arrays, in push order. */
function consentCommands(): unknown[][] {
  return (window.dataLayer ?? [])
    .filter(isArguments)
    .map((entry) => Array.from(entry, (value: unknown) => value))
    .filter((command) => command[0] === "consent");
}

/** Run the head script exactly as the browser would: as source text. */
function runHeadScript(containerId = "GTM-KCDK35KC"): void {
  // `Reflect.apply` rather than a direct call: `new Function` is typed as the
  // untyped `Function`, and the unit under test IS script source.
  Reflect.apply(new Function(gtmHeadScript(containerId)), undefined, []);
}

beforeEach(() => {
  Reflect.deleteProperty(window, "dataLayer");
  window.localStorage.clear();
  document.head.innerHTML = "";
});

afterEach(() => {
  Reflect.deleteProperty(window, "dataLayer");
  window.localStorage.clear();
  document.head.innerHTML = "";
});

const DENIED = {
  ad_storage: "denied",
  analytics_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};
const GRANTED = {
  ad_storage: "granted",
  analytics_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
};

describe("gtmHeadScript", () => {
  it("defaults every consent type to GRANTED before the container loads — there is no banner", () => {
    runHeadScript();

    expect(consentCommands()).toEqual([["consent", "default", GRANTED]]);
    // The default precedes the container's start event, which is what makes
    // gtm.js read it.
    const layer = window.dataLayer ?? [];
    const defaultAt = layer.findIndex((entry) => isArguments(entry) && entry[1] === "default");
    const startAt = layer.findIndex(
      (entry) => typeof entry === "object" && entry !== null && "gtm.start" in entry,
    );
    expect(defaultAt).toBeGreaterThanOrEqual(0);
    expect(startAt).toBeGreaterThan(defaultAt);
  });

  it("loads the configured container from Google, on every page", () => {
    runHeadScript();

    const script = document.head.querySelector("script");
    expect(script?.src).toBe("https://www.googletagmanager.com/gtm.js?id=GTM-KCDK35KC");
    expect(script?.async).toBe(true);
  });

  it("keeps a reject stored before the banner was removed, in the same tick", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "denied");

    runHeadScript();

    expect(consentCommands()).toEqual([
      ["consent", "default", GRANTED],
      ["consent", "update", DENIED],
    ]);
  });

  it("keeps a stored split answer signal by signal", () => {
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: true, marketing: false }));

    runHeadScript();

    expect(consentCommands()).toEqual([
      ["consent", "default", GRANTED],
      ["consent", "update", { ad_storage: "denied", analytics_storage: "granted", ad_user_data: "denied", ad_personalization: "denied" }],
    ]);
  });

  it("pushes nothing more for a stored accept — the default already says so", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: true, marketing: true }));

    runHeadScript();

    expect(consentCommands()).toEqual([["consent", "default", GRANTED]]);
  });

  it("ignores an unreadable stored answer", () => {
    window.localStorage.setItem("nexum_consent_v2", "{not json");

    runHeadScript();

    expect(consentCommands()).toEqual([["consent", "default", GRANTED]]);
  });
});
