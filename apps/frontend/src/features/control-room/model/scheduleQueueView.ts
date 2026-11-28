import type { MatchSummaryDto, ScheduleDto } from '@tournament-hub/contracts';

import { arrangeMatches, entryStarts, laterSource, queueEnd, type MatchTreeNode, type QueueEntry } from '@/features/control-room/model/scheduleQueue';
import { previewLineup } from '@/features/schedule/model/scheduleBoard';
import { formatClock, formatDayLabel } from '@/features/schedule/model/scheduleDateTime';
import type { ScheduleTimelineEntry } from '@/features/schedule/model/scheduleTiming';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';

// undefined: the pointer is over no drop position. null: the end of the queue.
export type DropTarget = number | null | undefined;

export type QueueRow = {
    entry: QueueEntry;
    route: string;
    start: string;
    lineup: string;
    waitsFor: string | null;
    canMoveUp: boolean;
    canMoveDown: boolean;
};

export type MatchTreeRow = {
    node: MatchTreeNode;
    open: boolean;
    free: MatchSummaryDto[];
    note: string;
};

export function scheduleCandidates(
    available: MatchSummaryDto[], otherSchedules: ScheduleDto[], entries: QueueEntry[],
): { matches: MatchSummaryDto[]; reasonById: Map<number, string> } {
    const matchById = new Map(available.map((match) => [match.id, match]));
    const reasonById = new Map(available.filter((match) => match.state === 'completed').map((match) => [match.id, 'Completed']));
    for (const schedule of otherSchedules) {
        for (const { match } of schedule.entries) {
            matchById.set(match.id, match);
            reasonById.set(match.id, `In ${schedule.name}`);
        }
    }
    for (const entry of entries) {
        reasonById.set(entry.match.id, 'Added');
    }

    return { matches: [...matchById.values()], reasonById };
}

export function scheduleDraftProblems(draft: { name: string; startsAt: string; entries: QueueEntry[] }, creating: boolean): string[] {
    const problems: string[] = [];
    if (!draft.name.trim()) {
        problems.push('A schedule needs a name.');
    }
    if (!draft.startsAt) {
        problems.push('A schedule needs a start time.');
    }
    if (creating && draft.entries.length === 0) {
        problems.push('Add at least one match to the schedule.');
    }

    return problems;
}

export function queueRows(entries: QueueEntry[], startMs: number | null, routes: Map<number, string>): QueueRow[] {
    const starts = entryStarts(entries, startMs ?? 0);

    return entries.map((entry, index) => {
        const lineup = previewLineup(entry.match);
        const source = laterSource(entries, index);

        return {
            entry,
            route: routes.get(entry.match.phaseGroupId) ?? '',
            start: startMs === null ? '–' : formatClock(starts[index]),
            lineup: [...lineup.playerNames, ...lineup.pendingSources].join(' · '),
            waitsFor: source ? `${routes.get(source.phaseGroupId) ?? ''} / ${source.name}` : null,
            canMoveUp: index > 0 && !entries[index - 1].locked,
            canMoveDown: index < entries.length - 1 && !entries[index + 1].locked,
        };
    });
}

export function dropLabel(entries: QueueEntry[], dragged: MatchSummaryDto[], target: DropTarget, startMs: number | null): string {
    const what = dragged.length === 1 ? dragged[0].name : `${dragged.length} matches`;
    if (startMs === null) {
        return `Drop ${what} here`;
    }
    const draggedIds = dragged.map((match) => match.id);
    const rest = entries.filter((entry) => !draggedIds.includes(entry.match.id));
    const at = rest.findIndex((entry) => entry.match.id === target);

    return `Drop ${what} here, starts at ${formatClock(queueEnd(at < 0 ? rest : rest.slice(0, at), startMs))}`;
}

export function queueEndLabel(entries: QueueEntry[], startMs: number | null): string | null {
    if (startMs === null || entries.length === 0) {
        return null;
    }
    const endMs = queueEnd(entries, startMs);
    const day = formatDayLabel(endMs);

    return `ends ${day === formatDayLabel(startMs) ? '' : `${day} `}${formatClock(endMs)}`;
}

export function entryCaption(entry: ScheduleTimelineEntry, route: string): string {
    return `${formatClock(entry.displayedStartAt)} · ${entry.expectedDurationMinutes} min · ${route}`;
}

// Branches that hold matches directly start closed, so a large tournament opens as a list of pools.
export function isBranchOpen(node: MatchTreeNode, toggled: ReadonlySet<string>, searching: boolean): boolean {
    if (searching) {
        return true;
    }
    const openAtFirst = !node.children.some((child) => child.isMatch);

    return toggled.has(node.key) ? !openAtFirst : openAtFirst;
}

export function matchTreeRows(
    tree: MatchTreeNode[], divisions: TournamentDivisionOption[], reasonById: Map<number, string>,
    view: { toggled: ReadonlySet<string>; searching: boolean; alternatePools: boolean },
): MatchTreeRow[] {
    return tree.flatMap((node) => {
        const open = isBranchOpen(node, view.toggled, view.searching);
        const free = arrangeMatches(node.matches.filter((match) => !reasonById.has(match.id)), divisions, view.alternatePools);
        const note = node.isMatch ? reasonById.get(node.matches[0].id) ?? '' : 'Nothing to add';

        return [{ node, open, free, note }, ...(open ? matchTreeRows(node.children, divisions, reasonById, view) : [])];
    });
}
