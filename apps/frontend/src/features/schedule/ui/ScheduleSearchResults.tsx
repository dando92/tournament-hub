import type { ScheduleSearchResult } from '@/features/schedule/model/scheduleDayView';
import ScheduleMatchRow from '@/features/schedule/ui/ScheduleMatchRow';

export default function ScheduleSearchResults({ results, selectedMatchId, onOpenMatch }: {
    results: ScheduleSearchResult[];
    selectedMatchId: number | null;
    onOpenMatch: (matchId: number) => void;
}) {
    if (results.length === 0) {
        return <p className="rounded-xl border border-dashed border-ui-border-strong py-8 text-center text-sm text-ui-text-mute">No scheduled match fits this search.</p>;
    }

    return (
        <div className="flex min-w-0 flex-col gap-4">
            {results.map(({ day, matches }) => (
                <section key={day.key} className="flex min-w-0 flex-col gap-2">
                    <h2 className="text-sm font-bold text-ui-text">{day.label}</h2>
                    <div className="divide-y divide-ui-separator overflow-hidden rounded-xl border border-ui-border">
                        {matches.map((match) => (
                            <ScheduleMatchRow
                                key={match.entry.id}
                                match={match}
                                context={[match.schedule.name, match.address?.division, match.address?.phase].filter(Boolean).join(' · ')}
                                selected={match.entry.match.id === selectedMatchId}
                                onOpen={onOpenMatch}
                            />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}
