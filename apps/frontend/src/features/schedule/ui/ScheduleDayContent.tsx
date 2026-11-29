import { useMemo, useState } from 'react';

import { dayKeyOf, type ScheduleDay } from '@/features/schedule/model/scheduleDays';
import { blocksByStart, blocksOpenAtFirst, scheduleBlocks, scheduleMatches, scheduleNow, type ScheduleBlock } from '@/features/schedule/model/scheduleDayView';
import ScheduleBlockSection from '@/features/schedule/ui/ScheduleBlockSection';
import ScheduleNowStrip from '@/features/schedule/ui/ScheduleNowStrip';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';

const LIST_CLASS = 'divide-y divide-ui-border overflow-hidden rounded-xl border border-ui-border';

export default function ScheduleDayContent({ day, divisions, compact, now, selectedMatchId, onOpenMatch }: {
    day: ScheduleDay;
    divisions: TournamentDivisionOption[];
    compact: boolean;
    now: Date;
    selectedMatchId: number | null;
    onOpenMatch: (matchId: number) => void;
}) {
    const [openByKey, setOpenByKey] = useState<ReadonlyMap<string, boolean>>(new Map());
    const columns = useMemo(
        () =>
            day.schedules.map((schedule) => {
                const matches = scheduleMatches(schedule, divisions, now);
                return { schedule, blocks: scheduleBlocks(matches), now: scheduleNow(schedule, matches) };
            }),
        [day, divisions, now],
    );
    const blocks = columns.flatMap((column) => column.blocks);
    const openAtFirst = blocksOpenAtFirst(blocks);
    const showsNow = day.key === dayKeyOf(now) || day.schedules.some((schedule) => schedule.status === 'running');

    function isOpen(block: ScheduleBlock): boolean {
        return openByKey.get(block.key) ?? openAtFirst.has(block.key);
    }

    function renderBlock(block: ScheduleBlock) {
        return (
            <ScheduleBlockSection
                key={block.key}
                block={block}
                open={isOpen(block)}
                showSchedule={compact && columns.length > 1}
                selectedMatchId={selectedMatchId}
                onToggle={() => setOpenByKey(new Map(openByKey).set(block.key, !isOpen(block)))}
                onOpenMatch={onOpenMatch}
            />
        );
    }

    if (blocks.length === 0) {
        return <p className="rounded-xl border border-dashed border-ui-border-strong py-8 text-center text-sm text-ui-text-mute">No matches on this day.</p>;
    }

    return (
        <div className="flex min-w-0 flex-col gap-4">
            {showsNow && <ScheduleNowStrip items={columns.map((column) => column.now)} now={now} onOpenMatch={onOpenMatch} />}
            {compact ? (
                <div className={LIST_CLASS}>{blocksByStart(blocks).map(renderBlock)}</div>
            ) : (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(16rem,100%),1fr))] items-start gap-3">
                    {columns.map((column) => (
                        <section key={column.schedule.id} className="flex min-w-0 flex-col gap-2">
                            <h3 className="break-words text-sm font-bold text-ui-text-soft">
                                {column.schedule.name}
                                {column.schedule.archivedAt && ' · Archived'}
                            </h3>
                            {column.blocks.length > 0 ? (
                                <div className={LIST_CLASS}>{column.blocks.map(renderBlock)}</div>
                            ) : (
                                <p className="text-sm text-ui-text-mute">No matches</p>
                            )}
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
