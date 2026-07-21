import { MINOR_MAX, toMinor, type CurrencyCode, type Minor } from "@nexum/contracts";
import { minorUnitExponent } from "@nexum/money";

/**
 * The major-unit ⇄ minor-unit boundary for admin price entry.
 *
 * An admin types "49.99"; the API stores 4999. This file is the ONLY place that
 * conversion happens in the dashboard, and it is deliberately the most paranoid
 * file in the slice, because every failure mode here ships product at the wrong
 * price.
 *
 * WHY STRING ARITHMETIC AND NOT `Math.round(Number(raw) * 100)`:
 * the float route is wrong in ways that do not show up until they do.
 * `1.005 * 100` is 100.49999999999999 in IEEE-754, so `Math.round` yields 100 —
 * a cent lost, silently, on a value the admin typed exactly. `Number("1e3")` is
 * 1000 and `Number("")` is 0, so a fat-fingered field becomes a free product
 * (the exact defect @nexum/money's `parseMinorUnitString` was written to kill on
 * the read path — this is its write-path twin). Splitting the string and padding
 * the fraction to the currency's exponent involves no float at any point.
 *
 * WHY GROUPING SEPARATORS ARE REJECTED RATHER THAN PARSED:
 * "1,234" is €1.234 to a Spanish admin and €1,234 to an English one. There is no
 * way to disambiguate from the string alone, and guessing wrong is a 1000×
 * pricing error in either direction. Rejecting with a message the admin can act
 * on ("remove the thousands separator") is the only outcome that cannot ship a
 * €1,234 product for €1.23. Both `.` and `,` are accepted as the DECIMAL mark,
 * because a Spanish-default store's operators type "49,99" and refusing that
 * would be hostile — that case is unambiguous, so it is allowed.
 *
 * WHY AN OVER-LONG FRACTION IS REJECTED RATHER THAN ROUNDED:
 * "49.999" is not a euro price. Rounding it to 50.00 silently overcharges and
 * rounding to 49.99 silently undercharges; both hide a typo that the admin is
 * standing right there to fix. Rounding is correct when money is being *split*
 * (see @nexum/money's allocator) and wrong when it is being *entered*.
 */

/**
 * Discriminated union rather than throw-or-null.
 *
 * A form needs the failure REASON to render next to the field, and a `null`
 * return cannot carry one. Throwing would be worse: invalid input is the
 * expected steady state of a form the user is still typing into, not an
 * exceptional condition.
 */
export type MoneyInputResult =
  | { readonly ok: true; readonly value: Minor }
  | { readonly ok: false; readonly error: MoneyInputError };

export type MoneyInputError =
  | "EMPTY"
  | "NOT_A_NUMBER"
  | "GROUPING_SEPARATOR"
  | "NEGATIVE"
  | "TOO_MANY_DECIMALS"
  | "TOO_LARGE";

/**
 * Human-facing message per failure. Kept beside the codes so a new failure mode
 * cannot be added without deciding what the admin is told about it.
 *
 * TODO (followUps): these are the one user-facing string set in this slice not
 * yet routed through next-intl — libs/i18n is a stub and the dashboard message
 * catalogue is owned by another slice. The KEYS are stable, so the swap is
 * mechanical.
 */
export const MONEY_INPUT_MESSAGES: Readonly<Record<MoneyInputError, string>> = {
  EMPTY: "Enter a price.",
  NOT_A_NUMBER: "Enter a number, for example 49.99.",
  GROUPING_SEPARATOR:
    "Remove the thousands separator — enter 1234.56 rather than 1,234.56.",
  NEGATIVE: "A price cannot be negative.",
  TOO_MANY_DECIMALS: "Too many decimal places for this currency.",
  TOO_LARGE: "That price is larger than the system allows.",
};

/** Every character that can show up as whitespace in a pasted amount. */
const WHITESPACE = /[\s  ]/g;

/**
 * Parse an admin-entered major-unit amount into integer minor units.
 *
 * Returns a `Minor`, so the result is unassignable to a plain-number slot and
 * cannot be accidentally re-multiplied by 100 downstream.
 */
export function parseMajorUnitInput(
  raw: string,
  currency: CurrencyCode,
): MoneyInputResult {
  const compact = raw.replace(WHITESPACE, "");

  if (compact.length === 0) {
    return { ok: false, error: "EMPTY" };
  }

  // Checked before the shape test so a negative gets its own message instead of
  // the generic "enter a number" — the admin's mistake is semantic, not typing.
  if (compact.startsWith("-")) {
    return { ok: false, error: "NEGATIVE" };
  }

  const separatorCount = countOccurrences(compact, ".") + countOccurrences(compact, ",");
  if (separatorCount > 1) {
    return { ok: false, error: "GROUPING_SEPARATOR" };
  }

  // Digits, optionally one separator, optionally more digits. `1e3`, `+5`, `0x10`
  // and a bare "." all fail here rather than reaching Number().
  const shape = /^(\d+)(?:[.,](\d*))?$/.exec(compact);
  if (shape === null) {
    return { ok: false, error: "NOT_A_NUMBER" };
  }

  // `noUncheckedIndexedAccess` makes these `string | undefined`. Group 1 always
  // participates when the regex matches, but the compiler cannot know that and a
  // non-null assertion is banned — so it is narrowed, not asserted.
  const integerPart = shape[1];
  if (integerPart === undefined) {
    return { ok: false, error: "NOT_A_NUMBER" };
  }
  const fractionPart = shape[2] ?? "";

  const exponent = minorUnitExponent(currency);
  if (fractionPart.length > exponent) {
    // Covers zero-decimal currencies (JPY, KRW) for free: exponent 0 means any
    // fractional digit at all is rejected.
    return { ok: false, error: "TOO_MANY_DECIMALS" };
  }

  // "49.9" with exponent 2 is 49.90, i.e. 4990 — pad, never truncate.
  const minorDigits = `${integerPart}${fractionPart.padEnd(exponent, "0")}`;

  // Strip leading zeros so "0000049.99" does not become an over-long numeric
  // string; "" (all zeros) normalises back to "0".
  const normalised = minorDigits.replace(/^0+(?=\d)/, "");

  const parsed = Number(normalised);
  if (!Number.isSafeInteger(parsed) || parsed > MINOR_MAX) {
    return { ok: false, error: "TOO_LARGE" };
  }

  // `toMinor` re-validates against the contracts schema. Belt and braces on
  // purpose: this is the only place in the dashboard that mints a Minor from
  // user input, so it pays the cost of the second check.
  return { ok: true, value: toMinor(parsed) };
}

/**
 * Render minor units back into the plain major-unit string a form input holds.
 *
 * NOT localised, and that is deliberate: this feeds `<input value>`, where the
 * value must round-trip through `parseMajorUnitInput` unchanged. Localised
 * display money goes through @nexum/money's `formatMoney`, which is locale-aware
 * and produces "49,99 €" — a string this parser would reject, as it should.
 */
export function formatMinorAsInput(amount: Minor, currency: CurrencyCode): string {
  const exponent = minorUnitExponent(currency);
  if (exponent === 0) {
    return String(amount);
  }

  const digits = String(Math.abs(amount)).padStart(exponent + 1, "0");
  const splitAt = digits.length - exponent;
  const sign = amount < 0 ? "-" : "";

  return `${sign}${digits.slice(0, splitAt)}.${digits.slice(splitAt)}`;
}

function countOccurrences(value: string, character: string): number {
  let count = 0;
  for (const char of value) {
    if (char === character) {
      count += 1;
    }
  }
  return count;
}
