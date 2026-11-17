/** Time left until a promotion ends, split for display. */
export interface Remaining {
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
}

/**
 * What is left between `now` and `endsAt`, or null once it has passed.
 *
 * Counts down to the promotion's REAL end (`Promotion.endsAt`, from the API).
 * Whole seconds, rounded down, so the display never shows a second that has
 * not yet been given.
 */
export function remainingUntil(endsAt: string, now: number): Remaining | null {
  const left = Math.floor((Date.parse(endsAt) - now) / 1000);
  if (!Number.isFinite(left) || left <= 0) return null;
  return {
    days: Math.floor(left / 86_400),
    hours: Math.floor((left % 86_400) / 3_600),
    minutes: Math.floor((left % 3_600) / 60),
    seconds: left % 60,
  };
}

/** `hh:mm:ss`, zero-padded. */
export function clock(remaining: Remaining): string {
  return [remaining.hours, remaining.minutes, remaining.seconds]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}
