import type { ScheduleBlockState } from '@/features/schedule/model/scheduleDayView';
import StatusIcon from '@/shared/components/ui/StatusIcon';
import type { Status } from '@/shared/components/ui/status';

const GLYPH: Record<Exclude<ScheduleBlockState, 'playing'>, { status: Status; label: string }> = {
    completed: { status: 'done', label: 'Completed' },
    waiting: { status: 'pending', label: 'Waiting' },
    blocked: { status: 'failed', label: 'Blocked' },
    started: { status: 'running', label: 'In progress' },
    upcoming: { status: 'idle', label: 'Not started' },
};

export default function ScheduleStateGlyph({ state }: { state: ScheduleBlockState }) {
    if (state === 'playing') {
        return (
            <span role="img" aria-label="Playing now" className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                <span className="h-2.5 w-2.5 rounded-full bg-state-live" />
            </span>
        );
    }

    return <StatusIcon status={GLYPH[state].status} label={GLYPH[state].label} />;
}
