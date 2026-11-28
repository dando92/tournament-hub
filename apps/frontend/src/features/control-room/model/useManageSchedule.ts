import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MatchSummaryDto, ScheduleDto } from '@tournament-hub/contracts';

import type { QueueEntry } from '@/features/control-room/model/scheduleQueue';
import * as api from '@/features/schedule/api/schedule.api';
import { scheduleKeys } from '@/features/schedule/api/schedule.keys';
import { localDateTimeToIso, toLocalDateTimeValue } from '@/features/schedule/model/scheduleDateTime';
import { apiErrorMessages } from '@/shared/lib/apiError';

export type ScheduleDraft = {
    name: string;
    startsAt: string;
    defaultMinutes: number;
    entries: QueueEntry[];
};

type ManagedSchedule = { schedule: ScheduleDto | null; unassigned: MatchSummaryDto[] };

// Never cached: a draft is built once, from what the server holds when the page opens.
export function useManagedSchedule(tournamentId: number, scheduleId: number | null, enabled: boolean): { data: ManagedSchedule | null; failed: boolean } {
    const creation = useQuery({
        queryKey: scheduleKeys.creation(tournamentId), queryFn: () => api.getCreationData(tournamentId), enabled: enabled && scheduleId === null, gcTime: 0, retry: false,
    });
    const editor = useQuery({
        queryKey: scheduleKeys.editor(scheduleId ?? 0), queryFn: () => api.getEditor(scheduleId ?? 0), enabled: enabled && scheduleId !== null, gcTime: 0, retry: false,
    });
    const source = scheduleId === null ? creation.data : editor.data;

    return {
        data: source ? { schedule: editor.data?.schedule ?? null, unassigned: source.unassignedMatches } : null,
        failed: creation.isError || editor.isError,
    };
}

export function useSaveSchedule(tournamentId: number, schedule: ScheduleDto | null) {
    const queryClient = useQueryClient();
    const [saving, setSaving] = useState(false);
    const [initial] = useState(schedule);
    const stored = useRef(schedule ? { id: schedule.id, version: schedule.version } : null);

    function refreshLists() {
        return Promise.all(scheduleKeys.lists(tournamentId).map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    }

    async function rememberVersion(id: number) {
        stored.current = { id, version: (await api.getEditor(id)).schedule.version };
    }

    async function write(draft: ScheduleDraft): Promise<number> {
        const name = draft.name.trim();
        const willStartAt = localDateTimeToIso(draft.startsAt);
        const inputs = draft.entries.map((entry) => ({ matchId: entry.match.id, expectedDurationMinutes: entry.expectedDurationMinutes }));
        const creating = stored.current === null;
        if (!stored.current) {
            const sameDuration = inputs.every((input) => input.expectedDurationMinutes === draft.defaultMinutes);
            const id = await api.createSchedule(tournamentId, {
                name, willStartAt, defaultExpectedDurationMinutes: draft.defaultMinutes, matchIds: sameDuration ? inputs.map((input) => input.matchId) : [],
            });
            if (sameDuration) {
                return id;
            }
            // From here the schedule exists: a retry has to fill it rather than create a second one.
            stored.current = { id, version: 1 };
            await rememberVersion(id);
        }

        const { id, version } = stored.current;
        await api.replaceEntries(id, version, inputs);
        const unchanged = initial !== null && name === initial.name && draft.startsAt === toLocalDateTimeValue(initial.willStartAt);
        if (creating || unchanged) {
            return id;
        }
        try {
            await api.updateSchedule(id, name, willStartAt);
        } catch (error) {
            // The order is stored and may have moved the version on, which a retry needs to know.
            await rememberVersion(id);
            throw error;
        }

        return id;
    }

    return {
        saving,
        save: async (draft: ScheduleDraft): Promise<{ id: number } | { errors: string[] }> => {
            setSaving(true);
            try {
                return { id: await write(draft) };
            } catch (error) {
                console.error('Schedule save failed', error);
                return { errors: apiErrorMessages(error, 'The schedule could not be saved.') };
            } finally {
                await refreshLists();
                setSaving(false);
            }
        },
        remove: async (): Promise<void> => {
            if (stored.current) {
                await api.deleteSchedule(stored.current.id);
                await refreshLists();
            }
        },
    };
}
