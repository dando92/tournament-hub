import { formatClock } from '@/features/schedule/model/scheduleDateTime';
import { matchCaption, type ScheduleMatch } from '@/features/schedule/model/scheduleDayView';
import ScheduleStateGlyph from '@/features/schedule/ui/ScheduleStateGlyph';
import { focusRing } from '@/styles/buttonStyles';

export default function ScheduleMatchRow({ match, context, selected, onOpen }: {
    match: ScheduleMatch;
    context: string | null;
    selected: boolean;
    onOpen: (matchId: number) => void;
}) {
    const { entry, state } = match;

    return (
        <button
            type="button"
            aria-current={selected ? 'true' : undefined}
            onClick={() => onOpen(entry.match.id)}
            className={`grid min-h-12 w-full grid-cols-[2.75rem_auto_minmax(0,1fr)] items-center gap-x-2.5 px-3 py-1.5 text-left transition-colors ${focusRing} focus-visible:ring-inset ${
                selected ? 'bg-ui-selected shadow-[inset_3px_0_0_0_rgb(var(--ui-accent))]' : 'bg-ui-row hover:bg-ui-raised'
            }`}
        >
            <span className="text-xs font-semibold tabular-nums text-ui-text-mute">{formatClock(match.startMs)}</span>
            <ScheduleStateGlyph state={state} />
            <span className="min-w-0">
                <span className={`block break-words text-sm ${state === 'completed' ? 'text-ui-text-soft' : 'font-semibold text-ui-text'}`}>{entry.match.name}</span>
                <span className="block break-words text-xs text-ui-text-mute">{[context, matchCaption(match)].filter(Boolean).join(' · ')}</span>
            </span>
        </button>
    );
}
