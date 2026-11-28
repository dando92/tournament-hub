import type { MatchResultEntryDto, MatchResultStateDto } from '@tournament-hub/contracts';

import { AdvancementRouting, PlacementPointEntry, placementStatus, resolvePlacements } from '@tournament/competition/placement/placement.resolver';
import { AttemptRecord, attemptInputs } from '@tournament/competition/placement/tiebreak-attempts';

// The aggregates and the projections both resolve through this file, over the
// entity or the row they hold, so what is read cannot disagree with what advances.

export type RoundRecord = {
    counted?: boolean;
    song?: unknown;
    standings?: Array<{ player: { id: number }; points: number; score?: { percentage: number | string; isFailed: boolean } | null }>;
};

export type SeededPlayer = { playerId: number; seed: number | null };

export type PoolMatchRecord = {
    committed: boolean;
    playerIds: number[];
    playerPoints: Array<Pick<MatchResultEntryDto, 'playerId' | 'points'>> | null;
};

export function countedRounds<T extends RoundRecord>(rounds: T[]): T[] {
    return rounds.filter((round) => round.counted !== false);
}

export function averagePercentage(rounds: RoundRecord[], playerId: number): number | null {
    const percentages = countedRounds(rounds)
        .flatMap((round) => round.standings ?? [])
        .filter((standing) => standing.player?.id === playerId && standing.score && !standing.score.isFailed)
        .map((standing) => Number(standing.score.percentage));

    return percentages.length === 0 ? null : percentages.reduce((total, percentage) => total + percentage, 0) / percentages.length;
}

// A match has points once every counted round is settled, and none before.
export function matchPoints(rounds: RoundRecord[], players: SeededPlayer[]): PlacementPointEntry[] | null {
    const counted = countedRounds(rounds);
    if (players.length === 0 || counted.length === 0) {
        return null;
    }

    const settled = counted.every((round) => {
        const standings = round.standings ?? [];
        return round.song
            ? players.every(({ playerId }) => standings.some((standing) => standing.player.id === playerId))
            : standings.some((standing) => standing.points > 0);
    });
    if (!settled) {
        return null;
    }

    return players.map(({ playerId, seed }) => ({
        playerId,
        points: counted.reduce((total, round) => total + ((round.standings ?? []).find((standing) => standing.player.id === playerId)?.points ?? 0), 0),
        averagePercentage: averagePercentage(counted, playerId),
        seed,
    }));
}

export function isPoolDecided(matches: Array<Pick<PoolMatchRecord, 'committed'>>): boolean {
    return matches.length > 0 && matches.every((match) => match.committed);
}

export function poolPoints(matches: PoolMatchRecord[], seedOf: (playerId: number) => number | null): PlacementPointEntry[] {
    const totals = new Map<number, number>();
    for (const match of matches) {
        const points = new Map((match.playerPoints ?? []).map((entry) => [entry.playerId, entry.points]));
        for (const playerId of match.playerIds) {
            totals.set(playerId, (totals.get(playerId) ?? 0) + (points.get(playerId) ?? 0));
        }
    }

    return [...totals].map(([playerId, points]) => ({ playerId, points, seed: seedOf(playerId) }));
}

// `rules` must already be the outgoing rules of the source being resolved.
export function resolveResult(points: PlacementPointEntry[] | null, tiebreaks: AttemptRecord[], rules: AdvancementRouting[]): MatchResultStateDto {
    if (!points) {
        return { status: 'incomplete', entries: [], ambiguousTies: [] };
    }
    const resolution = resolvePlacements(points, attemptInputs(tiebreaks), rules);

    return { status: placementStatus(resolution), ...resolution };
}
