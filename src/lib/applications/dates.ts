// Calendar-day maths on "YYYY-MM-DD" strings with integers only, so nothing
// here reads the clock or a time zone. Imports nothing.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isValidYmd(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

// Days since 1970-01-01 (day 0, a Thursday).
export function dayNumber(ymd: string): number {
  const [year, month, day] = ymd.split("-").map(Number);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

export function ymdFromDayNumber(n: number): string {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365,
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addDays(ymd: string, n: number): string {
  return ymdFromDayNumber(dayNumber(ymd) + n);
}

// The Monday of the week the day is in.
export function weekStart(ymd: string): string {
  const n = dayNumber(ymd);
  // Day 0 was a Thursday, so n + 3 counts from a Monday.
  return ymdFromDayNumber(n - ((((n + 3) % 7) + 7) % 7));
}

// "2026-03-03" to "Mar 3".
export function shortLabel(ymd: string): string {
  const [, month, day] = ymd.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

// A date as the Google Sheet shows it ("May 18, 2026", with a full or
// three-letter month and an optional comma) or as YYYY-MM-DD, to
// YYYY-MM-DD. Null for anything else: dates with slashes are refused
// because nothing says which number is the month.
export function parseSheetDate(text: string): string | null {
  const value = text.trim();
  if (isValidYmd(value)) return value;
  const match = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(value);
  if (!match) return null;
  const name = match[1].toLowerCase();
  const month = MONTH_NAMES.findIndex(
    (full) => full === name || full.slice(0, 3) === name || (name === "sept" && full === "september"),
  );
  if (month < 0) return null;
  const ymd = `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  return isValidYmd(ymd) ? ymd : null;
}

// "2026-05-18" to "May 18, 2026", the way the sheet shows its dates.
export function formatSheetDate(ymd: string): string {
  const [year, month, day] = ymd.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}
