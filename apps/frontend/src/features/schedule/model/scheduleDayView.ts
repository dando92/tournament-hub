import type { ScheduleDto } from '@tournament-hub/contracts';

import { previewLineup } from '@/features/schedule/model/matchLineup';
import { competitionAddress, type CompetitionAddress } from '@/features/schedule/model/scheduleContext';
import type { ScheduleDay } from '@/features/schedule/model/scheduleDays';
import { isScheduleBlocked } from '@/features/schedule/model/scheduleStatus';
import { buildScheduleTimeline, type ScheduleTimelineEntry } from '@/features/schedule/model/scheduleTiming';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';

export type ScheduleMatchState = 'completed' | 'playing' | 'waiting' | 'blocked' | 'upcoming';

export type ScheduleBlockState = ScheduleMatchState | 'started';

export type ScheduleMatch = {
    schedule: ScheduleDto;
    entry: ScheduleTimelineEntry;
    address: CompetitionAddress | null;
    state: ScheduleMatchState;
    startMs: number;
    endMs: number;
};

export type ScheduleBlock = {
    key: string;
    schedule: ScheduleDto;
    title: string;
    state: ScheduleBlockState;
    matches: ScheduleMatch[];
    completedCount: number;
    showsPool: boolean;
    startMs: number;
    endMs: number;
};

export type ScheduleNow = {
    schedule: ScheduleDto;
    current: ScheduleMatch | null;
    next: ScheduleMatch | null;
};

export type ScheduleSearchResult = { day: ScheduleDay; matches: ScheduleMatch[] };

export function scheduleMatches(schedule: ScheduleDto, divisions: TournamentDivisionOption[], now: Date): ScheduleMatch[] {
    return buildScheduleTimeline(schedule, now).entries.map((entry) => {
        const current = entry.id === schedule.currentEntryId;
        const startMs = new Date(entry.startedAt ?? entry.estimatedStartAt).getTime();
        const plannedEndMs = startMs + entry.expectedDurationMinutes * 60_000;
        const expectedEndMs = current && entry.startedAt ? Math.max(plannedEndMs, now.getTime()) : plannedEndMs;

        return {
            schedule,
            entry,
            address: competitionAddress(divisions, entry.match.phaseGroupId),
            state: matchState(schedule, entry, current),
            startMs,
            endMs: entry.completedAt ? new Date(entry.completedAt).getTime() : expectedEndMs,
        };
    });
}

// Grouped by phase rather than pool, so a queue that alternates parallel pools stays one block.
export function scheduleBlocks(matches: ScheduleMatch[]): ScheduleBlock[] {
    const runs: ScheduleMatch[][] = [];
    for (const match of matches) {
        const run = runs[runs.length - 1];
        if (run && run[0].address?.phaseId === match.address?.phaseId) {
            run.push(match);
        } else {
            runs.push([match]);
        }
    }

    return runs.map(toBlock);
}

export function blocksByStart(blocks: ScheduleBlock[]): ScheduleBlock[] {
    return [...blocks].sort((left, right) => left.startMs - right.startMs);
}

// One block per schedule opens by itself: the one holding its current match, or the first not yet played.
export function blocksOpenAtFirst(blocks: ScheduleBlock[]): ReadonlySet<string> {
    const open = new Map<number, string>();
    for (const block of blocks) {
        const isCurrent = block.matches.some(({ state }) => isCurrentState(state));
        if (isCurrent || (block.state !== 'completed' && !open.has(block.schedule.id))) {
            open.set(block.schedule.id, block.key);
        }
    }

    return new Set(open.values());
}

export function scheduleNow(schedule: ScheduleDto, matches: ScheduleMatch[]): ScheduleNow {
    const currentIndex = schedule.status === 'running' ? matches.findIndex(({ entry, state }) => entry.id === schedule.currentEntryId && state !== 'completed') : -1;

    return {
        schedule,
        current: matches[currentIndex] ?? null,
        next: matches.slice(currentIndex + 1).find(({ state }) => state !== 'completed') ?? null,
    };
}

export function matchCaption({ entry, state }: ScheduleMatch): string {
    const lineup = previewLineup(entry.match);
    if (state === 'completed') {
        return lineup.winnerName ? `Won by ${lineup.winnerName}` : 'Completed';
    }

    return [...lineup.playerNames, ...lineup.pendingSources].join(' · ') || 'No players yet';
}

export function searchSchedule(days: ScheduleDay[], divisions: TournamentDivisionOption[], search: string, now: Date): ScheduleSearchResult[] {
    const query = search.trim().toLowerCase();
    if (!query) {
        return [];
    }

    return days
        .map((day) => ({
            day,
            matches: day.schedules
                .flatMap((schedule) => scheduleMatches(schedule, divisions, now))
                .filter((match) => searchableText(match).includes(query))
                .sort((left, right) => left.startMs - right.startMs),
        }))
        .filter(({ matches }) => matches.length > 0);
}

function searchableText({ schedule, entry, address }: ScheduleMatch): string {
    const { playerNames } = previewLineup(entry.match);

    return [schedule.name, entry.match.name, address?.division, address?.phase, address?.pool, ...playerNames].join('\n').toLowerCase();
}

function toBlock(matches: ScheduleMatch[]): ScheduleBlock {
    const [{ schedule, entry, address }] = matches;

    return {
        key: `${schedule.id}:${entry.id}`,
        schedule,
        title: address ? `${address.division} · ${address.phase}` : 'Tournament matches',
        state: blockState(matches),
        matches,
        completedCount: matches.filter(({ state }) => state === 'completed').length,
        showsPool: new Set(matches.map((match) => match.address?.pool)).size > 1,
        startMs: matches[0].startMs,
        endMs: Math.max(...matches.map((match) => match.endMs)),
    };
}

function blockState(matches: ScheduleMatch[]): ScheduleBlockState {
    const current = matches.find(({ state }) => isCurrentState(state));
    if (current) {
        return current.state;
    }
    if (matches.every(({ state }) => state === 'completed')) {
        return 'completed';
    }

    return matches.some(({ state }) => state === 'completed') ? 'started' : 'upcoming';
}

function isCurrentState(state: ScheduleMatchState): boolean {
    return state === 'playing' || state === 'waiting' || state === 'blocked';
}

function matchState(schedule: ScheduleDto, entry: ScheduleTimelineEntry, current: boolean): ScheduleMatchState {
    if (entry.match.state === 'completed' || entry.completedAt) {
        return 'completed';
    }
    if (!current) {
        return 'upcoming';
    }
    if (isScheduleBlocked(schedule)) {
        return 'blocked';
    }
    if (schedule.staleCode) {
        return 'waiting';
    }

    return entry.match.active ? 'playing' : 'upcoming';
}
