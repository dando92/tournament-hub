import { useState } from 'react';

import { dateOfDayKey } from '@/features/schedule/model/scheduleCalendar';
import { formatLongDay } from '@/features/schedule/model/scheduleDateTime';
import { dayKeyOf, type ScheduleDay } from '@/features/schedule/model/scheduleDays';
import ScheduleCalendar from '@/features/schedule/ui/ScheduleCalendar';
import ScheduleDayContent from '@/features/schedule/ui/ScheduleDayContent';
import ScheduleFold from '@/features/schedule/ui/ScheduleFold';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';
import { useMediaQuery } from '@/shared/lib/useMediaQuery';

export default function ScheduleOverview({ days, selectedDay, dayRequested, divisions, now, selectedMatchId, onSelectDay, onOpenMatch }: {
    days: ScheduleDay[];
    selectedDay: ScheduleDay;
    dayRequested: boolean;
    divisions: TournamentDivisionOption[];
    now: Date;
    selectedMatchId: number | null;
    onSelectDay: (dayKey: string) => void;
    onOpenMatch: (matchId: number) => void;
}) {
    const compact = !useMediaQuery('(min-width: 1024px)');
    const [showsMonth, setShowsMonth] = useState(() => !dayRequested && !days.some((day) => day.key === dayKeyOf(now)));
    const folded = compact && !showsMonth;
    const content = <ScheduleDayContent day={selectedDay} divisions={divisions} compact={compact} now={now} selectedMatchId={selectedMatchId} onOpenMatch={onOpenMatch} />;

    function selectDay(dayKey: string): void {
        setShowsMonth(false);
        onSelectDay(dayKey);
    }

    if (days.length === 1) {
        return content;
    }

    const calendar = (
        <ScheduleCalendar
            days={days}
            selected={selectedDay}
            folded={folded}
            highlightSelected={!compact || folded}
            now={now}
            onSelect={selectDay}
            onUnfold={() => setShowsMonth(true)}
        />
    );

    if (compact) {
        return (
            <div className="min-w-0">
                <div className="sticky -top-4 z-20 -mt-2 bg-ui-canvas pb-2 pt-4">{calendar}</div>
                <ScheduleFold open={folded}>
                    <div className="p-1">{content}</div>
                </ScheduleFold>
            </div>
        );
    }

    return (
        <div className="grid min-w-0 grid-cols-[16rem_minmax(0,1fr)] items-start gap-6">
            <div className="sticky top-0">{calendar}</div>
            <div className="flex min-w-0 flex-col gap-3">
                <h2 className="flex min-h-11 items-center text-lg font-bold text-ui-text">{formatLongDay(dateOfDayKey(selectedDay.key))}</h2>
                {content}
            </div>
        </div>
    );
}
