// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calendarDateFromToday, daysUntil, parseCalendarDate } from "./dates";

describe.each(["America/Chicago", "UTC", "Europe/Berlin", "Pacific/Auckland"])(
  "in %s",
  (timeZone) => {
    beforeEach(() => {
      vi.stubEnv("TZ", timeZone);
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });

    it.each([
      ["just after midnight", 0, 5],
      ["late in the evening", 23, 30],
    ])("counts days from the local date %s", (_name, hours, minutes) => {
      vi.setSystemTime(new Date(2026, 11, 30, hours, minutes));
      expect(daysUntil("2026-12-29")).toBe(-1);
      expect(daysUntil("2026-12-30")).toBe(0);
      expect(daysUntil("2026-12-31")).toBe(1);
      expect(calendarDateFromToday()).toBe("2026-12-30");
      expect(calendarDateFromToday(3)).toBe("2027-01-02");
    });

    it("counts whole days across clock changes", () => {
      vi.setSystemTime(new Date(2026, 0, 1, 12));
      expect(daysUntil("2026-12-31")).toBe(364);
      expect(daysUntil("2026-07-01")).toBe(181);
    });

    it("keeps the calendar date when shown", () => {
      const date = parseCalendarDate("2027-01-02");
      expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([
        2027, 0, 2,
      ]);
    });
  }
);
