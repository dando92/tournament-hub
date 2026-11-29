import { dayKeyOf, type ScheduleDay } from '@/features/schedule/model/scheduleDays';

export type CalendarCell = {
    key: string;
    date: Date;
    inMonth: boolean;
    today: boolean;
    day: ScheduleDay | null;
    completedCount: number;
    matchCount: number;
};

export function monthKeyOf(dayKey: string): string {
    return dayKey.slice(0, 7);
}

export function calendarMonths(days: ScheduleDay[]): string[] {
    return [...new Set(days.map((day) => monthKeyOf(day.key)))];
}

export function dateOfDayKey(dayKey: string): Date {
    const [year, month, date] = dayKey.split('-').map(Number);

    return new Date(year, month - 1, date);
}

export function calendarWeeks(monthKey: string, days: ScheduleDay[], now: Date): CalendarCell[][] {
    const first = dateOfDayKey(`${monthKey}-01`);
    const leading = (first.getDay() + 6) % 7;
    const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();

    return Array.from({ length: Math.ceil((leading + length) / 7) }, (_, week) =>
        Array.from({ length: 7 }, (_, weekday) => {
            const date = new Date(first.getFullYear(), first.getMonth(), week * 7 + weekday - leading + 1);
            return toCell(date, monthKey, days, now);
        }),
    );
}

function toCell(date: Date, monthKey: string, days: ScheduleDay[], now: Date): CalendarCell {
    const key = dayKeyOf(date);
    const day = days.find((candidate) => candidate.key === key) ?? null;
    const entries = day?.schedules.flatMap((schedule) => schedule.entries) ?? [];

    return {
        key,
        date,
        inMonth: monthKeyOf(key) === monthKey,
        today: key === dayKeyOf(now),
        day,
        completedCount: entries.filter((entry) => entry.completedAt || entry.match.state === 'completed').length,
        matchCount: entries.length,
    };
}
