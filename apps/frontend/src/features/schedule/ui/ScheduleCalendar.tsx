import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronLeft, faChevronRight } from '@fortawesome/free-solid-svg-icons';

import { calendarMonths, calendarWeeks, dateOfDayKey, monthKeyOf, type CalendarCell } from '@/features/schedule/model/scheduleCalendar';
import { formatLongDay, formatMonth, formatWeekday } from '@/features/schedule/model/scheduleDateTime';
import type { ScheduleDay } from '@/features/schedule/model/scheduleDays';
import ScheduleFold from '@/features/schedule/ui/ScheduleFold';
import { btnGhost, btnSecondary, focusRing } from '@/styles/buttonStyles';

export default function ScheduleCalendar({ days, selected, folded, highlightSelected, now, onSelect, onUnfold }: {
    days: ScheduleDay[];
    selected: ScheduleDay;
    folded: boolean;
    highlightSelected: boolean;
    now: Date;
    onSelect: (dayKey: string) => void;
    onUnfold: () => void;
}) {
    const [browsedMonth, setBrowsedMonth] = useState<string | null>(null);
    const months = calendarMonths(days);
    const month = !folded && browsedMonth && months.includes(browsedMonth) ? browsedMonth : monthKeyOf(selected.key);
    const monthIndex = months.indexOf(month);
    const weeks = calendarWeeks(month, days, now);

    function select(dayKey: string): void {
        setBrowsedMonth(null);
        onSelect(dayKey);
    }

    return (
        <div role="group" aria-label="Tournament days" className="min-w-0">
            <div className="flex min-h-11 items-center gap-1">
                <h2 className="min-w-0 flex-1 text-sm font-bold text-ui-text">
                    {folded ? formatLongDay(dateOfDayKey(selected.key)) : formatMonth(dateOfDayKey(`${month}-01`))}
                </h2>
                {folded && (
                    <button type="button" onClick={onUnfold} className={`${btnSecondary} min-h-11 text-sm`}>
                        Month
                    </button>
                )}
                {!folded && months.length > 1 && (
                    <>
                        <button
                            type="button"
                            aria-label="Previous month"
                            disabled={monthIndex === 0}
                            onClick={() => setBrowsedMonth(months[monthIndex - 1])}
                            className={`${btnGhost} h-11 w-11`}
                        >
                            <FontAwesomeIcon icon={faChevronLeft} className="text-xs" />
                        </button>
                        <button
                            type="button"
                            aria-label="Next month"
                            disabled={monthIndex === months.length - 1}
                            onClick={() => setBrowsedMonth(months[monthIndex + 1])}
                            className={`${btnGhost} h-11 w-11`}
                        >
                            <FontAwesomeIcon icon={faChevronRight} className="text-xs" />
                        </button>
                    </>
                )}
            </div>
            <div aria-hidden className="grid grid-cols-7 gap-1 px-1 text-center text-[11px] font-semibold text-ui-text-mute">
                {weeks[0].map((cell) => (
                    <span key={cell.key}>{formatWeekday(cell.date)}</span>
                ))}
            </div>
            {weeks.map((week) => (
                <ScheduleFold key={week[0].key} open={!folded || week.some((cell) => cell.key === selected.key)}>
                    <div className="grid grid-cols-7 gap-1 p-1">
                        {week.map((cell) => (
                            <DayCell key={cell.key} cell={cell} selected={highlightSelected && cell.key === selected.key} onSelect={select} />
                        ))}
                    </div>
                </ScheduleFold>
            ))}
        </div>
    );
}

function DayCell({ cell, selected, onSelect }: { cell: CalendarCell; selected: boolean; onSelect: (dayKey: string) => void }) {
    const numberClass = cell.today ? 'underline decoration-2 underline-offset-4' : '';
    if (!cell.day) {
        return (
            <span aria-current={cell.today ? 'date' : undefined} className="flex h-11 items-center justify-center text-sm tabular-nums text-ui-text-mute">
                {cell.inMonth && <span className={numberClass}>{cell.date.getDate()}</span>}
            </span>
        );
    }

    return (
        <button
            type="button"
            aria-pressed={selected}
            aria-current={cell.today ? 'date' : undefined}
            aria-label={`${formatLongDay(cell.date)}, ${cell.completedCount} of ${cell.matchCount} matches completed`}
            onClick={() => onSelect(cell.key)}
            className={`flex h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-ui-border-strong px-1 text-sm font-bold tabular-nums text-ui-text transition-colors ${focusRing} focus-visible:ring-inset ${
                selected ? 'bg-ui-selected shadow-[inset_0_-3px_0_0_rgb(var(--ui-accent))]' : 'bg-ui-surface hover:bg-ui-raised'
            }`}
        >
            <span className={numberClass}>{cell.date.getDate()}</span>
            <span aria-hidden className="h-1 w-full max-w-8 overflow-hidden rounded-full bg-ui-border">
                <span className="block h-full bg-ui-text-soft" style={{ width: `${(cell.completedCount / Math.max(cell.matchCount, 1)) * 100}%` }} />
            </span>
        </button>
    );
}
