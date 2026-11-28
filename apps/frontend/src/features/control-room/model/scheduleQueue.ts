import type { MatchSummaryDto, ScheduleEntryDto } from '@tournament-hub/contracts';

import { phaseGroupLabel } from '@/features/division/model/phaseGroupLabel';
import { poolsAreVisible } from '@/features/division/model/poolVisibility';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';

export type QueueEntry = {
    match: MatchSummaryDto;
    expectedDurationMinutes: number;
    locked: boolean;
};

export type MatchTreeNode = {
    key: string;
    label: string;
    level: number;
    matches: MatchSummaryDto[];
    isMatch: boolean;
    children: MatchTreeNode[];
};

export const FALLBACK_DURATION_MINUTES = 30;

export function toQueueEntry(entry: ScheduleEntryDto): QueueEntry {
    return {
        match: entry.match,
        expectedDurationMinutes: entry.expectedDurationMinutes,
        locked: entry.match.state === 'completed' || entry.completedAt !== null,
    };
}

export function poolRoutes(divisions: TournamentDivisionOption[]): Map<number, string> {
    const routes = new Map<number, string>();
    for (const division of divisions) {
        for (const phase of division.phases) {
            for (const pool of phase.phaseGroups ?? []) {
                const path = [division.name, phase.name, ...(poolsAreVisible(phase) ? [phaseGroupLabel(pool)] : [])];
                routes.set(pool.id, path.join(' / '));
            }
        }
    }

    return routes;
}

export function commonDuration(entries: QueueEntry[]): number {
    const counts = new Map<number, number>();
    for (const entry of entries) {
        counts.set(entry.expectedDurationMinutes, (counts.get(entry.expectedDurationMinutes) ?? 0) + 1);
    }

    return [...counts].sort((left, right) => right[1] - left[1])[0]?.[0] ?? FALLBACK_DURATION_MINUTES;
}

export function entryStarts(entries: QueueEntry[], startMs: number): number[] {
    let cursor = startMs;

    return entries.map((entry) => {
        const start = cursor;
        cursor += entry.expectedDurationMinutes * 60_000;
        return start;
    });
}

export function queueEnd(entries: QueueEntry[], startMs: number): number {
    return startMs + entries.reduce((total, entry) => total + entry.expectedDurationMinutes, 0) * 60_000;
}

// The match an insertion lands before, or null for the end of the queue. Locked matches keep what precedes them.
export function insertionTarget(entries: QueueEntry[], movingIds: number[], index: number): number | null {
    let at = index;
    while (at < entries.length && (entries[at].locked || movingIds.includes(entries[at].match.id))) {
        at += 1;
    }

    return entries[at]?.match.id ?? null;
}

export function placeInQueue(entries: QueueEntry[], matches: MatchSummaryDto[], beforeId: number | null, defaultMinutes: number): QueueEntry[] {
    const movingIds = matches.map((match) => match.id);
    const moving = matches.map(
        (match) => entries.find((entry) => entry.match.id === match.id) ?? { match, expectedDurationMinutes: defaultMinutes, locked: false },
    );
    const rest = entries.filter((entry) => !movingIds.includes(entry.match.id));
    const found = rest.findIndex((entry) => entry.match.id === beforeId);
    const at = found < 0 ? rest.length : found;

    return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

export function moveEntry(entries: QueueEntry[], index: number, step: 1 | -1): QueueEntry[] {
    const other = index + step;
    if (!entries[index] || !entries[other] || entries[index].locked || entries[other].locked) {
        return entries;
    }
    const next = [...entries];
    [next[index], next[other]] = [next[other], next[index]];

    return next;
}

export function laterSource(entries: QueueEntry[], index: number): MatchSummaryDto | null {
    return entries.slice(index + 1).find((candidate) => !candidate.locked && feeds(candidate.match, entries[index].match))?.match ?? null;
}

export function arrangeMatches(matches: MatchSummaryDto[], divisions: TournamentDivisionOption[], alternatePools: boolean): MatchSummaryDto[] {
    const preferred: MatchSummaryDto[] = [];
    for (const division of divisions) {
        for (const phase of division.phases) {
            const pools = (phase.phaseGroups ?? []).map((pool) =>
                inBracketOrder(matches.filter((match) => match.phaseGroupId === pool.id).sort((left, right) => left.id - right.id)),
            );
            preferred.push(...(alternatePools ? interleave(pools) : pools.flat()));
        }
    }

    return inBracketOrder(preferred);
}

export function sortQueue(entries: QueueEntry[], divisions: TournamentDivisionOption[], alternatePools: boolean): QueueEntry[] {
    const open = entries.filter((entry) => !entry.locked);
    const ordered = arrangeMatches(open.map((entry) => entry.match), divisions, alternatePools);
    const entryById = new Map(open.map((entry) => [entry.match.id, entry]));

    return [...entries.filter((entry) => entry.locked), ...ordered.map((match) => entryById.get(match.id)!)];
}

export function buildMatchTree(divisions: TournamentDivisionOption[], matches: MatchSummaryDto[], search: string): MatchTreeNode[] {
    const routes = poolRoutes(divisions);
    const needle = search.trim().toLowerCase();
    const shown = matches.filter((match) => {
        const text = [routes.get(match.phaseGroupId) ?? '', match.name, match.subtitle, ...match.entrants.map((entrant) => entrant.player?.playerName ?? entrant.name)];
        return text.join(' ').toLowerCase().includes(needle);
    });

    function matchNodes(poolId: number, level: number): MatchTreeNode[] {
        return inBracketOrder(shown.filter((match) => match.phaseGroupId === poolId).sort((left, right) => left.id - right.id)).map((match) => ({
            key: `match-${match.id}`, label: match.name, level, matches: [match], isMatch: true, children: [],
        }));
    }

    function branch(key: string, label: string, level: number, children: MatchTreeNode[]): MatchTreeNode {
        return { key, label, level, matches: children.flatMap((child) => child.matches), isMatch: false, children };
    }

    return divisions
        .map((division) => {
            const phases = division.phases.map((phase) => {
                const pools = phase.phaseGroups ?? [];
                const children = poolsAreVisible(phase)
                    ? pools.map((pool) => branch(`pool-${pool.id}`, phaseGroupLabel(pool), 2, matchNodes(pool.id, 3)))
                    : pools.flatMap((pool) => matchNodes(pool.id, 2));
                return branch(`phase-${phase.id}`, phase.name, 1, children.filter((child) => child.matches.length > 0));
            });
            return branch(`division-${division.id}`, division.name, 0, phases.filter((phase) => phase.matches.length > 0));
        })
        .filter((division) => division.matches.length > 0);
}

function feeds(source: MatchSummaryDto, target: MatchSummaryDto): boolean {
    return target.incomingRules.some((rule) => rule.sourceId === (rule.sourceKind === 'match' ? source.id : source.phaseGroupId));
}

function inBracketOrder(matches: MatchSummaryDto[]): MatchSummaryDto[] {
    const remaining = [...matches];
    const ordered: MatchSummaryDto[] = [];
    while (remaining.length > 0) {
        const free = remaining.findIndex((match) => !remaining.some((candidate) => candidate !== match && feeds(candidate, match)));
        // A cycle leaves nothing free; taking the first keeps every match in the result.
        ordered.push(...remaining.splice(Math.max(free, 0), 1));
    }

    return ordered;
}

function interleave(pools: MatchSummaryDto[][]): MatchSummaryDto[] {
    const longest = Math.max(0, ...pools.map((pool) => pool.length));

    return Array.from({ length: longest }, (_, round) => pools.flatMap((pool) => pool[round] ?? [])).flat();
}
