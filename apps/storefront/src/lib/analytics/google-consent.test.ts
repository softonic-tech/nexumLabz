import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { gtmHeadScript, updateGoogleConsent } from "./google-consent";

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
  it("defaults every consent type to DENIED before the container loads", () => {
    runHeadScript();

    expect(consentCommands()).toEqual([["consent", "default", DENIED]]);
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

  it("restores a returning visitor's accept in the same tick, so their first view is not counted as denied", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");

    runHeadScript();

    expect(consentCommands()).toEqual([
      ["consent", "default", DENIED],
      ["consent", "update", GRANTED],
    ]);
  });

  it("restores a split answer signal by signal", () => {
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: true, marketing: false }));

    runHeadScript();

    expect(consentCommands()).toEqual([
      ["consent", "default", DENIED],
      ["consent", "update", { ad_storage: "denied", analytics_storage: "granted", ad_user_data: "denied", ad_personalization: "denied" }],
    ]);
  });

  it("restores marketing-only consent too", () => {
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: false, marketing: true }));

    runHeadScript();

    expect(consentCommands()[1]).toEqual([
      "consent",
      "update",
      { ad_storage: "granted", analytics_storage: "denied", ad_user_data: "granted", ad_personalization: "granted" },
    ]);
  });

  it("ignores an unreadable stored answer", () => {
    window.localStorage.setItem("nexum_consent_v2", "{not json");

    runHeadScript();

    expect(consentCommands()).toEqual([["consent", "default", DENIED]]);
  });

  it("keeps a visitor who rejected at the denied default", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "denied");

    runHeadScript();

    expect(consentCommands()).toEqual([["consent", "default", DENIED]]);
  });

  it("redacts ad click ids from the pings sent while ad storage is denied", () => {
    runHeadScript();

    const commands = (window.dataLayer ?? []).filter(isArguments).map((entry) => Array.from(entry, (value: unknown) => value));
    expect(commands).toContainEqual(["set", "ads_data_redaction", true]);
  });
});

describe("updateGoogleConsent", () => {
  it("pushes the banner's answer as a gtag command (an Arguments object, never an array)", () => {
    runHeadScript();

    updateGoogleConsent({ analytics: true, marketing: true });
    updateGoogleConsent({ analytics: false, marketing: false });

    expect(consentCommands()).toEqual([
      ["consent", "default", DENIED],
      ["consent", "update", GRANTED],
      ["consent", "update", DENIED],
    ]);
  });

  it("follows each update with a cookie_consent_update event, for the container's non-Google tags", () => {
    runHeadScript();

    updateGoogleConsent({ analytics: true, marketing: true });
    updateGoogleConsent({ analytics: true, marketing: false });

    const layer = window.dataLayer ?? [];
    const events = layer.filter((entry) => !isArguments(entry) && typeof entry === "object" && entry !== null && "ad_storage" in entry);
    expect(events).toEqual([
      { event: "cookie_consent_update", analytics_storage: "granted", ad_storage: "granted" },
      { event: "cookie_consent_update", analytics_storage: "granted", ad_storage: "denied" },
    ]);
    // After the consent command, so a tag fired by the event sees the new state.
    const lastUpdate = layer.findLastIndex((entry) => isArguments(entry) && entry[1] === "update");
    expect(layer.indexOf(events[1])).toBeGreaterThan(lastUpdate);
  });

  it("does nothing when no container created a dataLayer", () => {
    expect(() => updateGoogleConsent({ analytics: true, marketing: true })).not.toThrow();
    expect(window.dataLayer).toBeUndefined();
  });
});
