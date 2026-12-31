const MS_PER_DAY = 1000 * 60 * 60 * 24;

/**
 * Expiration dates are calendar dates ("2027-01-02") with no time or zone.
 * `new Date("2027-01-02")` reads one as midnight UTC, which is the day before
 * anywhere west of Greenwich, so read it as midnight local time instead.
 */
export function parseCalendarDate(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** The local calendar date, a number of days from today, as "YYYY-MM-DD". */
export function calendarDateFromToday(days = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Whole days until a calendar date: 0 is today, negative is in the past. */
export function daysUntil(value: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // Rounded because days are 23 or 25 hours long when clocks change.
  return Math.round(
    (parseCalendarDate(value).getTime() - today.getTime()) / MS_PER_DAY
  );
}
