import { DomainError } from "../shared/errors";
import { assertNever } from "../shared/exhaustive";

export type WeekdayNumber = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const WEEKDAY_LABELS: Record<WeekdayNumber, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type RecurrenceType = "none" | "daily" | "weekdays" | "weekly" | "interval";

export type RecurrenceSchedule =
  | { readonly type: "none" }
  | { readonly type: "daily" }
  | { readonly type: "weekdays"; readonly days: readonly WeekdayNumber[] }
  | { readonly type: "weekly"; readonly dayOfWeek: WeekdayNumber }
  | { readonly type: "interval"; readonly everyDays: number; readonly anchorDate: string };

export function parseWeekdayNumber(value: number): WeekdayNumber | null {
  if (!Number.isInteger(value) || value < 0 || value > 6) {
    return null;
  }
  switch (value) {
    case 0:
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
      return value;
    default:
      return null;
  }
}

export function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_PATTERN.test(value)) {
    return false;
  }
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function computeLocalDateKey(nowMs: number, timezone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const formatted = formatter.format(new Date(nowMs));
    if (DATE_KEY_PATTERN.test(formatted)) {
      return formatted;
    }
  } catch {
    // Fallback to UTC if stored timezone string is unsupported by host ICU.
  }
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function validateRecurrenceSchedule(schedule: RecurrenceSchedule): RecurrenceSchedule {
  switch (schedule.type) {
    case "none":
      return { type: "none" };
    case "daily":
      return { type: "daily" };
    case "weekdays": {
      const seen = new Set<WeekdayNumber>();
      for (const raw of schedule.days) {
        const day = parseWeekdayNumber(raw);
        if (day === null) {
          throw new DomainError("INVALID_INPUT", "Weekday values must be integers from 0 to 6.");
        }
        seen.add(day);
      }
      if (seen.size === 0) {
        throw new DomainError("INVALID_INPUT", "Select at least one weekday for a weekday quest.");
      }
      const sorted = Array.from(seen).sort((a, b) => a - b);
      return { type: "weekdays", days: sorted };
    }
    case "weekly": {
      const day = parseWeekdayNumber(schedule.dayOfWeek);
      if (day === null) {
        throw new DomainError("INVALID_INPUT", "Weekly day must be an integer from 0 to 6.");
      }
      return { type: "weekly", dayOfWeek: day };
    }
    case "interval": {
      if (
        !Number.isInteger(schedule.everyDays) ||
        schedule.everyDays < 2 ||
        schedule.everyDays > 365
      ) {
        throw new DomainError(
          "INVALID_INPUT",
          "Interval recurrence must be an integer between 2 and 365 days.",
        );
      }
      const anchorDate = schedule.anchorDate.trim();
      if (!isValidDateKey(anchorDate)) {
        throw new DomainError("INVALID_INPUT", "Interval anchor date must be YYYY-MM-DD.");
      }
      return { type: "interval", everyDays: schedule.everyDays, anchorDate };
    }
    default:
      return assertNever(schedule, "Unhandled recurrence schedule type");
  }
}

const MS_PER_DAY = 86_400_000;

function dateKeyToDayNumber(dateKey: string): number {
  const parts = dateKey.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

function dayNumberToDateKey(dayNum: number): string {
  return new Date(dayNum * MS_PER_DAY).toISOString().slice(0, 10);
}

function dayNumberToWeekday(dayNum: number): WeekdayNumber {
  const raw = new Date(dayNum * MS_PER_DAY).getUTCDay();
  return parseWeekdayNumber(raw) ?? 0;
}

export function computeActiveCycleKey(
  schedule: RecurrenceSchedule,
  nowMs: number,
  timezone: string,
): string {
  const todayKey = computeLocalDateKey(nowMs, timezone);
  const todayNum = dateKeyToDayNumber(todayKey);

  switch (schedule.type) {
    case "none":
    case "daily":
      return todayKey;
    case "weekdays": {
      for (let offset = 0; offset < 7; offset += 1) {
        const candidate = todayNum - offset;
        if (schedule.days.includes(dayNumberToWeekday(candidate))) {
          return dayNumberToDateKey(candidate);
        }
      }
      return todayKey;
    }
    case "weekly": {
      for (let offset = 0; offset < 7; offset += 1) {
        const candidate = todayNum - offset;
        if (dayNumberToWeekday(candidate) === schedule.dayOfWeek) {
          return dayNumberToDateKey(candidate);
        }
      }
      return todayKey;
    }
    case "interval": {
      const anchorNum = dateKeyToDayNumber(schedule.anchorDate);
      const cycleIndex = Math.max(0, Math.floor((todayNum - anchorNum) / schedule.everyDays));
      return dayNumberToDateKey(anchorNum + cycleIndex * schedule.everyDays);
    }
    default:
      return assertNever(schedule, "Unhandled recurrence schedule type");
  }
}

export function computePreviousCycleKey(
  schedule: RecurrenceSchedule,
  currentCycleKey: string,
): string | null {
  const currentNum = dateKeyToDayNumber(currentCycleKey);

  switch (schedule.type) {
    case "none":
      return null;
    case "daily":
      return dayNumberToDateKey(currentNum - 1);
    case "weekdays": {
      for (let offset = 1; offset <= 7; offset += 1) {
        const candidate = currentNum - offset;
        if (schedule.days.includes(dayNumberToWeekday(candidate))) {
          return dayNumberToDateKey(candidate);
        }
      }
      return null;
    }
    case "weekly":
      return dayNumberToDateKey(currentNum - 7);
    case "interval": {
      const anchorNum = dateKeyToDayNumber(schedule.anchorDate);
      const prevNum = currentNum - schedule.everyDays;
      return prevNum >= anchorNum ? dayNumberToDateKey(prevNum) : null;
    }
    default:
      return assertNever(schedule, "Unhandled recurrence schedule type");
  }
}

export function formatRecurrenceSummary(schedule: RecurrenceSchedule): string {
  switch (schedule.type) {
    case "none":
      return "One-off";
    case "daily":
      return "Daily";
    case "weekdays":
      return schedule.days.map((day) => WEEKDAY_LABELS[day]).join(", ");
    case "weekly":
      return `Weekly · ${WEEKDAY_LABELS[schedule.dayOfWeek]}`;
    case "interval":
      return `Every ${schedule.everyDays} days`;
    default:
      return assertNever(schedule, "Unhandled recurrence schedule type");
  }
}
