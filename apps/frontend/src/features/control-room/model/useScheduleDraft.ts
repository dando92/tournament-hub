import { useEffect, useMemo, useState } from 'react';
import type { MatchSummaryDto, ScheduleDto } from '@tournament-hub/contracts';

import { commonDuration, moveEntry, placeInQueue, sortQueue, toQueueEntry, type QueueEntry } from '@/features/control-room/model/scheduleQueue';
import { defaultScheduleStartValue, toLocalDateTimeValue } from '@/features/schedule/model/scheduleDateTime';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';

export function useScheduleDraft(schedule: ScheduleDto | null, divisions: TournamentDivisionOption[]) {
    const [initial] = useState(() => ({
        name: schedule?.name ?? '',
        startsAt: schedule ? toLocalDateTimeValue(schedule.willStartAt) : defaultScheduleStartValue(),
        entries: (schedule?.entries ?? []).map(toQueueEntry),
    }));
    const [name, setName] = useState(initial.name);
    const [startsAt, setStartsAt] = useState(initial.startsAt);
    const [entries, setEntries] = useState(initial.entries);
    const [defaultMinutes, setDefaultMinutes] = useState(() => commonDuration(initial.entries));
    const [history, setHistory] = useState<QueueEntry[][]>([]);

    const dirty = useMemo(
        () => name !== initial.name || startsAt !== initial.startsAt || fingerprint(entries) !== fingerprint(initial.entries),
        [name, startsAt, entries, initial],
    );

    useEffect(() => {
        if (!dirty) {
            return;
        }
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);

        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);

    function change(next: QueueEntry[]) {
        setHistory((current) => [...current, entries]);
        setEntries(next);
    }

    function undo() {
        const previous = history[history.length - 1];
        if (previous) {
            setEntries(previous);
            setHistory(history.slice(0, -1));
        }
    }

    return {
        name, setName, startsAt, setStartsAt, defaultMinutes, setDefaultMinutes, entries, dirty,
        canUndo: history.length > 0,
        undo,
        place: (matches: MatchSummaryDto[], beforeId: number | null) => change(placeInQueue(entries, matches, beforeId, defaultMinutes)),
        move: (index: number, step: 1 | -1) => change(moveEntry(entries, index, step)),
        remove: (matchId: number) => change(entries.filter((entry) => entry.match.id !== matchId)),
        setMinutes: (matchId: number, minutes: number) =>
            change(entries.map((entry) => (entry.match.id === matchId ? { ...entry, expectedDurationMinutes: minutes } : entry))),
        applyDefaultMinutes: () => change(entries.map((entry) => (entry.locked ? entry : { ...entry, expectedDurationMinutes: defaultMinutes }))),
        sort: (alternatePools: boolean) => change(sortQueue(entries, divisions, alternatePools)),
    };
}

function fingerprint(entries: QueueEntry[]): string {
    return entries.map((entry) => `${entry.match.id}:${entry.expectedDurationMinutes}`).join(',');
}
