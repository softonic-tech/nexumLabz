import { describe, expect, it } from "vitest";
import { openingHoursSchema, type OpeningHours } from "@nexum/contracts";

import esMessages from "../../../messages/es.json";
import enMessages from "../../../messages/en.json";
import { formatOpeningHours, groupOpeningHours, type DayLabels } from "./opening-hours";

/**
 * The day names come from the REAL catalogues, so these tests also prove the
 * `checkout.form.servicePoint.days` keys exist in both languages.
 */
const ES: DayLabels = esMessages.checkout.form.servicePoint.days;
const EN: DayLabels = enMessages.checkout.form.servicePoint.days;

const CLOSED_WEEK: OpeningHours = {
  monday: null,
  tuesday: null,
  wednesday: null,
  thursday: null,
  friday: null,
  saturday: null,
  sunday: null,
};

function week(overrides: Partial<OpeningHours>): OpeningHours {
  return openingHoursSchema.parse({ ...CLOSED_WEEK, ...overrides });
}

const split = (a: string, b: string, c: string, d: string) => [
  { from: a, to: b },
  { from: c, to: d },
];

/**
 * The three InPost points Sendcloud returned for 50002 Zaragoza on the real
 * account (apps/api/src/modules/fulfilment/__fixtures__/service-points.es-inpost-50002.json),
 * already mapped to the public contract's `{from, to}` shape by the API.
 */
const PAPELERIA_PILI = week({
  monday: split("08:00", "14:00", "17:00", "20:30"),
  tuesday: split("08:00", "14:00", "17:00", "20:30"),
  wednesday: split("08:00", "14:00", "17:00", "20:30"),
  thursday: split("08:00", "14:00", "17:00", "20:30"),
  friday: split("08:00", "14:00", "17:00", "20:30"),
  saturday: [{ from: "08:00", to: "14:00" }],
  sunday: null,
});

const ATM_ORDENADORES = week({
  monday: split("10:00", "13:30", "17:00", "20:00"),
  tuesday: split("10:00", "13:30", "17:00", "20:00"),
  wednesday: split("10:00", "13:30", "17:00", "20:00"),
  thursday: split("10:00", "13:30", "17:00", "20:00"),
  friday: split("10:00", "13:30", "17:00", "20:00"),
  saturday: [{ from: "10:00", to: "13:00" }],
  sunday: null,
});

const everyDay = [{ from: "08:00", to: "23:00" }];
const URBANWASH_LOCKER = week({
  monday: everyDay,
  tuesday: everyDay,
  wednesday: everyDay,
  thursday: everyDay,
  friday: everyDay,
  saturday: everyDay,
  sunday: everyDay,
});

describe("formatOpeningHours — the real fixture", () => {
  it("groups a split-shift weekday run and a Saturday morning (es)", () => {
    expect(formatOpeningHours(PAPELERIA_PILI, ES)).toBe(
      "Lun–Vie 08:00–14:00, 17:00–20:30 · Sáb 08:00–14:00",
    );
    expect(formatOpeningHours(ATM_ORDENADORES, ES)).toBe(
      "Lun–Vie 10:00–13:30, 17:00–20:00 · Sáb 10:00–13:00",
    );
  });

  it("the same weeks in English", () => {
    expect(formatOpeningHours(PAPELERIA_PILI, EN)).toBe(
      "Mon–Fri 08:00–14:00, 17:00–20:30 · Sat 08:00–14:00",
    );
    expect(formatOpeningHours(ATM_ORDENADORES, EN)).toBe(
      "Mon–Fri 10:00–13:30, 17:00–20:00 · Sat 10:00–13:00",
    );
  });

  it("a seven-day locker is ONE group", () => {
    expect(formatOpeningHours(URBANWASH_LOCKER, ES)).toBe("Lun–Dom 08:00–23:00");
    expect(formatOpeningHours(URBANWASH_LOCKER, EN)).toBe("Mon–Sun 08:00–23:00");
  });
});

describe("groupOpeningHours — the rules", () => {
  it("omits closed days entirely", () => {
    expect(groupOpeningHours(PAPELERIA_PILI).map((group) => [group.firstDay, group.lastDay])).toEqual([
      ["monday", "friday"],
      ["saturday", "saturday"],
    ]);
  });

  it("a closed day BREAKS a run even when the days either side match", () => {
    const hours = week({
      monday: everyDay,
      tuesday: everyDay,
      wednesday: null,
      thursday: everyDay,
      friday: everyDay,
    });
    expect(formatOpeningHours(hours, ES)).toBe("Lun–Mar 08:00–23:00 · Jue–Vie 08:00–23:00");
  });

  it("different shifts on adjacent days start a new group", () => {
    const hours = week({
      monday: [{ from: "09:00", to: "21:30" }],
      tuesday: [{ from: "09:00", to: "21:30" }],
      wednesday: [{ from: "09:00", to: "21:00" }],
    });
    expect(formatOpeningHours(hours, ES)).toBe("Lun–Mar 09:00–21:30 · Mié 09:00–21:00");
  });

  it("same first shift but a different second shift is NOT the same day", () => {
    const hours = week({
      monday: split("08:00", "14:00", "17:00", "20:30"),
      tuesday: split("08:00", "14:00", "17:00", "20:00"),
    });
    expect(groupOpeningHours(hours)).toHaveLength(2);
  });

  it("identical but non-adjacent days are separate groups, and Sunday never wraps to Monday", () => {
    const hours = week({ monday: everyDay, sunday: everyDay });
    expect(formatOpeningHours(hours, EN)).toBe("Mon 08:00–23:00 · Sun 08:00–23:00");
  });

  it("the reference layout: Mon–Sat one shift, Sunday a shorter one", () => {
    const monSat = [{ from: "09:00", to: "21:30" }];
    const hours = week({
      monday: monSat,
      tuesday: monSat,
      wednesday: monSat,
      thursday: monSat,
      friday: monSat,
      saturday: monSat,
      sunday: [{ from: "09:30", to: "14:30" }],
    });
    expect(formatOpeningHours(hours, ES)).toBe("Lun–Sáb 09:00–21:30 · Dom 09:30–14:30");
  });

  it("treats an empty shift list as closed", () => {
    const hours = week({ monday: [], tuesday: everyDay });
    expect(formatOpeningHours(hours, ES)).toBe("Mar 08:00–23:00");
  });

  it("closed all week formats to an empty string (the picker then shows no hours line)", () => {
    expect(groupOpeningHours(CLOSED_WEEK)).toEqual([]);
    expect(formatOpeningHours(CLOSED_WEEK, ES)).toBe("");
  });
});
