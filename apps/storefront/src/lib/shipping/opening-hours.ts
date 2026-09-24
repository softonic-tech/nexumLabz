import type { OpeningHours, OpeningShift } from "@nexum/contracts";

/**
 * A pickup point's week, compressed to one line the way the reference checkout
 * shows it: "Lun–Vie 08:00–14:00, 17:00–20:30 · Sáb 08:00–14:00".
 *
 * PURE and locale-agnostic on purpose: the day names are NOT here. The caller
 * passes them in from `messages/{es,en}.json` (`checkout.form.servicePoint.days`),
 * so this file holds the rule — group CONSECUTIVE days whose shifts are
 * identical, omit closed days — and the catalogue holds the words.
 *
 * Consecutive means adjacent in Monday→Sunday order with no wrap-around: a
 * point open Sunday and Monday reads "Lun … · Dom …", never "Dom–Lun", which a
 * shopper scanning left to right would misread.
 */

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const satisfies ReadonlyArray<keyof OpeningHours>;

export type Weekday = (typeof WEEKDAYS)[number];

/** Short day names, keyed like the contract. A total record, so a missing day is a compile error. */
export type DayLabels = Readonly<Record<Weekday, string>>;

export interface OpeningHoursGroup {
  readonly firstDay: Weekday;
  readonly lastDay: Weekday;
  readonly shifts: readonly OpeningShift[];
}

/** En dash, as in the reference: "Lun–Vie", "08:00–14:00". */
const RANGE = "–";

function sameShifts(a: readonly OpeningShift[], b: readonly OpeningShift[]): boolean {
  return (
    a.length === b.length &&
    a.every((shift, index) => shift.from === b[index]?.from && shift.to === b[index]?.to)
  );
}

/** Runs of consecutive open days with identical shifts, Monday first. Closed days break a run. */
export function groupOpeningHours(hours: OpeningHours): OpeningHoursGroup[] {
  const groups: OpeningHoursGroup[] = [];
  let current: { firstDay: Weekday; lastDay: Weekday; shifts: readonly OpeningShift[] } | null = null;

  for (const day of WEEKDAYS) {
    const shifts = hours[day];
    // `[]` is treated as closed too — a day with no shift has nothing to show.
    if (shifts === null || shifts.length === 0) {
      if (current !== null) groups.push(current);
      current = null;
      continue;
    }
    if (current !== null && sameShifts(current.shifts, shifts)) {
      current.lastDay = day;
      continue;
    }
    if (current !== null) groups.push(current);
    current = { firstDay: day, lastDay: day, shifts };
  }
  if (current !== null) groups.push(current);

  return groups;
}

/** "Lun–Vie 08:00–14:00, 17:00–20:30 · Sáb 08:00–14:00". Empty string when closed all week. */
export function formatOpeningHours(hours: OpeningHours, days: DayLabels): string {
  return groupOpeningHours(hours)
    .map((group) => {
      const range =
        group.firstDay === group.lastDay
          ? days[group.firstDay]
          : `${days[group.firstDay]}${RANGE}${days[group.lastDay]}`;
      const shifts = group.shifts.map((shift) => `${shift.from}${RANGE}${shift.to}`).join(", ");
      return `${range} ${shifts}`;
    })
    .join(" · ");
}
