import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { servicePointSchema } from "@nexum/contracts";

import {
  readChosenServicePoint,
  rememberChosenServicePoint,
  servicePointAddressLine,
} from "./chosen-point";

const PILI = servicePointSchema.parse({
  id: "12188365",
  name: "PAPELERIA PILI",
  shopType: "servicepoint",
  street: "CALLE DE LA BATALLA DE LEPANTO",
  houseNumber: "",
  postalCode: "50002",
  city: "ZARAGOZA",
  countryCode: "ES",
  distanceMeters: 1089,
  openingHours: {
    monday: null,
    tuesday: null,
    wednesday: null,
    thursday: null,
    friday: null,
    saturday: null,
    sunday: null,
  },
});

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("chosen pickup point hand-off", () => {
  it("round-trips the point for the SAME order number", () => {
    rememberChosenServicePoint("NX-2026-000123", PILI);

    expect(readChosenServicePoint("NX-2026-000123")).toEqual({
      name: "PAPELERIA PILI",
      address: "CALLE DE LA BATALLA DE LEPANTO, 50002 ZARAGOZA",
    });
  });

  it("never shows one order's point on another order's page", () => {
    rememberChosenServicePoint("NX-2026-000123", PILI);

    expect(readChosenServicePoint("NX-2026-000124")).toBeNull();
  });

  it("is null when nothing was stored, or the stored value is not ours", () => {
    expect(readChosenServicePoint("NX-2026-000123")).toBeNull();
    window.sessionStorage.setItem("nexum.checkout.servicePoint", "{not json");
    expect(readChosenServicePoint("NX-2026-000123")).toBeNull();
    window.sessionStorage.setItem("nexum.checkout.servicePoint", JSON.stringify({ orderNumber: "NX-2026-000123" }));
    expect(readChosenServicePoint("NX-2026-000123")).toBeNull();
  });

  it("swallows a storage that throws — no point shown, no crash", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });

    expect(() => rememberChosenServicePoint("NX-2026-000123", PILI)).not.toThrow();
    expect(readChosenServicePoint("NX-2026-000123")).toBeNull();
  });

  it("formats the address line, joining the house number only when there is one", () => {
    expect(servicePointAddressLine({ street: "Calle Mayor", houseNumber: "1", postalCode: "50002", city: "Zaragoza" })).toBe(
      "Calle Mayor 1, 50002 Zaragoza",
    );
  });
});
