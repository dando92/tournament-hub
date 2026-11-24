import type { AdvancementRuleDto, MatchPlacementTieDto, MatchResultEntryDto } from '@tournament-hub/contracts';

export type AdvancementRouting = Pick<AdvancementRuleDto, 'sourceKind' | 'sourceId' | 'sourcePlacement' | 'targetKind' | 'targetId' | 'targetSlot'>;

export type TiebreakPlacementInput = {
    id: number;
    sequence: number;
    invalidated: boolean;
    complete: boolean;
    entries: Array<{
        playerId: number;
        value: number | null;
        isFailed: boolean | null;
    }>;
};

export type PlacementPointEntry = {
    playerId: number;
    points: number;
    averagePercentage?: number | null;
    seed?: number | null;
};

export type PlacementStatus = 'incomplete' | 'tiebreak_required' | 'ready';

export type PlacementResolution = {
    entries: MatchResultEntryDto[];
    ambiguousTies: MatchPlacementTieDto[];
};

type PlacementGroup = MatchResultEntryDto[];
type Fallback = (entry: MatchResultEntryDto) => number | null;

export function placementStatus(resolution: PlacementResolution): PlacementStatus {
    return resolution.ambiguousTies.length > 0 ? 'tiebreak_required' : 'ready';
}

// `rules` must already be the outgoing rules of the source being resolved.
export function resolvePlacements(pointEntries: PlacementPointEntry[], tiebreaks: TiebreakPlacementInput[], rules: AdvancementRouting[]): PlacementResolution {
    let groups = pointGroups(pointEntries);

    for (const tiebreak of [...tiebreaks].sort((left, right) => left.sequence - right.sequence || left.id - right.id)) {
        if (tiebreak.invalidated || !tiebreak.complete) {
            continue;
        }

        const groupIndex = groups.findIndex((group) => samePlayers(group, tiebreak.entries));
        if (groupIndex < 0) {
            continue;
        }

        groups = [...groups.slice(0, groupIndex), ...splitGroup(groups[groupIndex], tiebreak), ...groups.slice(groupIndex + 1)];
    }

    const averages = new Map(pointEntries.map((entry) => [entry.playerId, entry.averagePercentage ?? null]));
    const seeds = new Map(pointEntries.map((entry) => [entry.playerId, entry.seed ?? null]));
    const fallbacks: Fallback[] = [
        (entry) => (averages.get(entry.playerId) === null ? null : Math.round(averages.get(entry.playerId) * 10_000)),
        (entry) => (seeds.get(entry.playerId) === null ? null : -seeds.get(entry.playerId)),
    ];

    return materialize(groups, rules, fallbacks);
}

function pointGroups(entries: PlacementPointEntry[]): PlacementGroup[] {
    const ordered = [...entries].sort((left, right) => right.points - left.points || left.playerId - right.playerId);
    const groups: PlacementGroup[] = [];

    for (const entry of ordered) {
        const last = groups.at(-1);
        const placed = { playerId: entry.playerId, points: entry.points, placement: 0 };
        if (last?.[0]?.points === entry.points) {
            last.push(placed);
        } else {
            groups.push([placed]);
        }
    }

    return groups;
}

function samePlayers(group: PlacementGroup, entries: TiebreakPlacementInput['entries']): boolean {
    if (group.length !== entries.length) {
        return false;
    }

    const players = new Set(group.map((entry) => entry.playerId));
    return entries.every((entry) => players.has(entry.playerId));
}

function splitGroup(group: PlacementGroup, tiebreak: TiebreakPlacementInput): PlacementGroup[] {
    const values = new Map(tiebreak.entries.map((entry) => [entry.playerId, entry]));
    const ordered = [...group].sort((left, right) => compareEvidence(values.get(left.playerId), values.get(right.playerId)) || left.playerId - right.playerId);
    const groups: PlacementGroup[] = [];

    for (const entry of ordered) {
        const last = groups.at(-1);
        const previous = last ? values.get(last[0].playerId) : null;
        const current = values.get(entry.playerId);
        if (last && compareEvidence(previous, current) === 0) {
            last.push(entry);
        } else {
            groups.push([entry]);
        }
    }

    return groups;
}

function compareEvidence(left: TiebreakPlacementInput['entries'][number] | null | undefined, right: TiebreakPlacementInput['entries'][number] | null | undefined): number {
    const leftFailed = left?.isFailed === true ? 1 : 0;
    const rightFailed = right?.isFailed === true ? 1 : 0;
    if (leftFailed !== rightFailed) {
        return leftFailed - rightFailed;
    }

    const leftValue = left?.value ?? null;
    const rightValue = right?.value ?? null;
    if (leftValue === rightValue) {
        return 0;
    }
    if (leftValue === null || rightValue === null) {
        return leftValue === null ? 1 : -1;
    }

    return Number(rightValue) - Number(leftValue);
}

function materialize(groups: PlacementGroup[], rules: AdvancementRouting[], fallbacks: Fallback[]): PlacementResolution {
    const ruleByPlacement = new Map(rules.map((rule) => [rule.sourcePlacement, rule]));
    const entries: MatchResultEntryDto[] = [];
    const ambiguousTies: MatchPlacementTieDto[] = [];
    let offset = 0;

    for (const group of groups) {
        const placement = offset + 1;

        if (separatesOutcomes(group, placement, ruleByPlacement)) {
            entries.push(...byPlayerId(group).map((entry) => ({ ...entry, placement })));
            ambiguousTies.push({
                playerIds: byPlayerId(group).map((entry) => entry.playerId),
                fromPlacement: placement,
                toPlacement: placement + group.length - 1,
            });
        } else {
            let settled = placement;
            for (const separated of splitByFallbacks(group, fallbacks)) {
                entries.push(...byPlayerId(separated).map((entry) => ({ ...entry, placement: settled })));
                settled += separated.length;
            }
        }

        offset += group.length;
    }

    return { entries, ambiguousTies };
}

function separatesOutcomes(group: PlacementGroup, placement: number, ruleByPlacement: Map<number, AdvancementRouting>): boolean {
    if (group.length < 2) {
        return false;
    }

    return new Set(group.map((_, index) => outcomeOf(ruleByPlacement.get(placement + index)))).size > 1;
}

function splitByFallbacks(group: PlacementGroup, fallbacks: Fallback[]): PlacementGroup[] {
    const [fallback, ...rest] = fallbacks;
    if (!fallback || group.length < 2) {
        return [group];
    }
    if (group.some((entry) => fallback(entry) === null)) {
        return splitByFallbacks(group, rest);
    }

    const ordered = [...group].sort((left, right) => fallback(right) - fallback(left) || left.playerId - right.playerId);
    const groups: PlacementGroup[] = [];

    for (const entry of ordered) {
        const last = groups.at(-1);
        if (last && fallback(last[0]) === fallback(entry)) {
            last.push(entry);
        } else {
            groups.push([entry]);
        }
    }

    return groups.flatMap((subgroup) => splitByFallbacks(subgroup, rest));
}

function byPlayerId(group: PlacementGroup): PlacementGroup {
    return [...group].sort((left, right) => left.playerId - right.playerId);
}

// The slot is left out: players tied into the same match or pool reach it either
// way, and only the order of their seats depends on the tie.
function outcomeOf(rule: AdvancementRouting | undefined): string {
    return rule ? `${rule.targetKind}:${rule.targetId}` : 'none';
}
