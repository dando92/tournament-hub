import { formatClock } from '@/features/schedule/model/scheduleDateTime';
import type { ScheduleNow } from '@/features/schedule/model/scheduleDayView';
import { summarizeSchedule } from '@/features/schedule/model/scheduleSummary';
import { ScheduleGlyph } from '@/features/schedule/ui/ScheduleSwitcher';
import { focusRing } from '@/styles/buttonStyles';

export default function ScheduleNowStrip({ items, now, onOpenMatch }: { items: ScheduleNow[]; now: Date; onOpenMatch: (matchId: number) => void }) {
    return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(16rem,100%),1fr))] gap-2 lg:gap-3">
            {items.map((item) => (
                <NowCard key={item.schedule.id} item={item} now={now} onOpenMatch={onOpenMatch} />
            ))}
        </div>
    );
}

function NowCard({ item, now, onOpenMatch }: { item: ScheduleNow; now: Date; onOpenMatch: (matchId: number) => void }) {
    const { schedule, current, next } = item;
    const summary = summarizeSchedule(schedule, now);
    const shown = current ?? next;
    const nextLabel = next ? `Next ${formatClock(next.startMs)} · ${next.entry.match.name}` : null;

    return (
        <button
            type="button"
            disabled={!shown}
            onClick={() => shown && onOpenMatch(shown.entry.match.id)}
            className={`flex min-h-14 min-w-0 flex-col justify-center rounded-xl border bg-ui-surface px-3 py-2 text-left transition-colors enabled:hover:bg-ui-raised ${focusRing} ${
                summary.live ? 'border-state-live' : 'border-ui-border'
            }`}
        >
            <span className="flex w-full items-center gap-2">
                <ScheduleGlyph summary={summary} />
                <span className="min-w-0 flex-1 break-words text-xs font-semibold text-ui-text-soft">
                    {schedule.name} · {summary.live ? 'Playing now' : summary.stateLabel}
                </span>
                {schedule.status === 'running' && summary.timing && <span className="text-xs tabular-nums text-ui-text-soft">{summary.timing.shortLabel}</span>}
            </span>
            {current && <span className="mt-0.5 break-words text-sm font-bold text-ui-text">{current.entry.match.name}</span>}
            <span className="break-words text-xs text-ui-text-mute">{nextLabel ?? (current ? 'Last match' : 'No matches left')}</span>
        </button>
    );
}
