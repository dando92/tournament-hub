import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScheduleDto } from '@tournament-hub/contracts';

import { calendarMonths, calendarWeeks } from '../../src/features/schedule/model/scheduleCalendar.ts';
import { groupSchedulesByDay } from '../../src/features/schedule/model/scheduleDays.ts';

const NOW = new Date(2026, 10, 28, 12);

function schedule(year: number, month: number, date: number): ScheduleDto {
    const entries = [
        { completedAt: '2026-11-28T10:00:00.000Z', match: { state: 'open' } },
        { completedAt: null, match: { state: 'completed' } },
        { completedAt: null, match: { state: 'open' } },
    ];

    return { willStartAt: new Date(year, month - 1, date, 23).toISOString(), entries } as ScheduleDto;
}

const days = groupSchedulesByDay([schedule(2026, 11, 28), schedule(2026, 10, 31), schedule(2026, 11, 1)]);

test('weeks start on Monday and cover the whole month', () => {
    const weeks = calendarWeeks('2026-11', days, NOW);

    assert.equal(weeks.length, 6);
    assert.ok(weeks.every((week) => week.length === 7));
    assert.equal(weeks[0][0].key, '2026-10-26');
    assert.equal(weeks[5][0].key, '2026-11-30');
});

test('the month the clocks change on has every date once', () => {
    const keys = calendarWeeks('2026-10', days, NOW).flat().filter((cell) => cell.inMonth).map((cell) => cell.key);

    assert.equal(keys.length, 31);
    assert.equal(new Set(keys).size, 31);
});

test('a February of exactly four weeks does not gain a fifth', () => {
    assert.equal(calendarWeeks('2027-02', [], NOW).length, 4);
});

test('a day carries its progress, and only today is today', () => {
    const today = calendarWeeks('2026-11', days, NOW).flat().filter((cell) => cell.today);

    assert.deepEqual(today.map((cell) => [cell.key, cell.completedCount, cell.matchCount]), [['2026-11-28', 2, 3]]);
});

test('a weekend that crosses the month keeps both days in its week', () => {
    const [week] = calendarWeeks('2026-11', days, NOW);

    assert.deepEqual(week.filter((cell) => cell.day).map((cell) => cell.key), ['2026-10-31', '2026-11-01']);
    assert.deepEqual(calendarMonths(days), ['2026-10', '2026-11']);
});
