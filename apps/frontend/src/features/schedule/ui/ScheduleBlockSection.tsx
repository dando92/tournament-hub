import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronDown, faChevronRight } from '@fortawesome/free-solid-svg-icons';

import { formatClock } from '@/features/schedule/model/scheduleDateTime';
import type { ScheduleBlock } from '@/features/schedule/model/scheduleDayView';
import ScheduleMatchRow from '@/features/schedule/ui/ScheduleMatchRow';
import ScheduleStateGlyph from '@/features/schedule/ui/ScheduleStateGlyph';
import { focusRing } from '@/styles/buttonStyles';

export default function ScheduleBlockSection({ block, open, showSchedule, selectedMatchId, onToggle, onOpenMatch }: {
    block: ScheduleBlock;
    open: boolean;
    showSchedule: boolean;
    selectedMatchId: number | null;
    onToggle: () => void;
    onOpenMatch: (matchId: number) => void;
}) {
    const [showCompleted, setShowCompleted] = useState(false);
    const hidesCompleted = !showCompleted && block.state !== 'completed' && block.completedCount > 0;
    const matches = hidesCompleted ? block.matches.filter(({ state }) => state !== 'completed') : block.matches;
    const time = `${formatClock(block.startMs)} – ${formatClock(block.endMs)}`;

    return (
        <section>
            <button
                type="button"
                aria-expanded={open}
                onClick={onToggle}
                className={`flex min-h-14 w-full items-center gap-2.5 bg-ui-raised px-3 py-2 text-left transition-colors hover:bg-ui-selected ${focusRing} focus-visible:ring-inset`}
            >
                <ScheduleStateGlyph state={block.state} />
                <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-bold text-ui-text">{block.title}</span>
                    <span className="block break-words text-xs tabular-nums text-ui-text-mute">{showSchedule ? `${time} · ${block.schedule.name}` : time}</span>
                </span>
                <span className="text-xs tabular-nums text-ui-text-mute">
                    {block.completedCount}/{block.matches.length}
                </span>
                <FontAwesomeIcon icon={open ? faChevronDown : faChevronRight} className="w-3 text-xs text-ui-text-mute" />
            </button>
            {open && (
                <div className="divide-y divide-ui-separator border-t border-ui-separator">
                    {hidesCompleted && (
                        <button
                            type="button"
                            onClick={() => setShowCompleted(true)}
                            className={`min-h-11 w-full bg-ui-row px-3 text-left text-xs text-ui-text-soft transition-colors hover:bg-ui-raised ${focusRing} focus-visible:ring-inset`}
                        >
                            Show {block.completedCount} completed
                        </button>
                    )}
                    {matches.map((match) => (
                        <ScheduleMatchRow
                            key={match.entry.id}
                            match={match}
                            context={block.showsPool ? match.address?.pool ?? null : null}
                            selected={match.entry.match.id === selectedMatchId}
                            onOpen={onOpenMatch}
                        />
                    ))}
                </div>
            )}
        </section>
    );
}
