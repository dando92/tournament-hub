import type { MatchPlacementTieDto } from '@tournament-hub/contracts';

import { countedRoundsOf } from '@/features/match/model/matchStatus';
import { openTiesOf } from '@/features/match/model/tiebreaks';
import type { Match, PoolStandings, TiebreakAlgorithm } from '@/features/match/model/types';

export type TiebreakOwner = { kind: 'match'; match: Match } | { kind: 'phase_group'; standings: PoolStandings };

export type TiebreakMode = 'song' | 'roll' | 'manual' | 'automatic';

export type Contender = { playerId: number; name: string; seed: number | null; average: number | null };

export type TiebreakChoice = {
    mode: TiebreakMode;
    algorithm: TiebreakAlgorithm;
    songId: number | null;
    drawnSongIds: number[];
};

export const POOL_SONG_REASON = 'A pool cannot play a song yet: its attempt has no way to reach a cabinet.';

export function tiesOfOwner(owner: TiebreakOwner): MatchPlacementTieDto[] {
    return owner.kind === 'match'
        ? openTiesOf(owner.match.resultState.ambiguousTies, owner.match.tiebreaks ?? [])
        : openTiesOf(owner.standings.ambiguousTies, owner.standings.tiebreaks);
}

export function contendersOf(owner: TiebreakOwner): Map<number, Contender> {
    if (owner.kind === 'phase_group') {
        return new Map(owner.standings.rows.flatMap(({ player, seedNum }) =>
            player ? [[player.id, { playerId: player.id, name: player.playerName, seed: seedNum, average: null }] as const] : [],
        ));
    }

    const rounds = countedRoundsOf(owner.match);

    return new Map(owner.match.entrants.flatMap((entrant) => {
        const player = entrant.participants?.[0]?.player;
        if (!player) {
            return [];
        }
        const percentages = rounds
            .flatMap((round) => round.standings.filter((standing) => standing.player.id === player.id && standing.score && !standing.score.isFailed))
            .map((standing) => Number(standing.score!.percentage));
        const average = percentages.length === 0 ? null : percentages.reduce((total, value) => total + value, 0) / percentages.length;

        return [[player.id, { playerId: player.id, name: player.playerName, seed: entrant.seedNum ?? null, average }] as const];
    }));
}

export function tiedContenders(tie: MatchPlacementTieDto | null, contenders: Map<number, Contender>): Contender[] {
    return (tie?.playerIds ?? []).map((playerId) => contenders.get(playerId) ?? { playerId, name: `Player ${playerId}`, seed: null, average: null });
}

// Previews what the API will compute: higher value first, a missing one last.
export function previewAutomaticOrder(
    tied: Contender[], algorithm: TiebreakAlgorithm,
): { order: Array<{ contender: Contender; value: number | null }>; stillTied: boolean } {
    const order = tied
        .map((contender) => ({ contender, value: automaticValue(algorithm, contender) }))
        .sort((left, right) => (right.value ?? -Infinity) - (left.value ?? -Infinity) || left.contender.playerId - right.contender.playerId);

    return { order, stillTied: new Set(order.map((entry) => entry.value)).size < order.length };
}

export function tiebreakProblems(tie: MatchPlacementTieDto | null, choice: TiebreakChoice): string[] {
    const problems: string[] = [];
    if (!tie) {
        problems.push('There is no tied placement left to resolve.');
    }
    if (choice.mode === 'song' && choice.songId === null) {
        problems.push('Choose the song that breaks the tie.');
    }
    if (choice.mode === 'roll' && choice.drawnSongIds.length === 0) {
        problems.push('Roll the song before creating the tiebreak.');
    }
    if (choice.mode === 'roll' && choice.drawnSongIds.length > 1) {
        problems.push('A tiebreak is played on one song: take the others out of the draw.');
    }

    return problems;
}

export function tiebreakRequest(choice: TiebreakChoice): { songId?: number; algorithm?: TiebreakAlgorithm } {
    switch (choice.mode) {
        case 'automatic':
            return { algorithm: choice.algorithm };
        case 'song':
            return { songId: choice.songId ?? undefined };
        case 'roll':
            return { songId: choice.drawnSongIds[0] };
        case 'manual':
            return {};
    }
}

function automaticValue(algorithm: TiebreakAlgorithm, contender: Contender): number | null {
    if (algorithm === 'DivisionSeed') {
        return contender.seed === null ? null : -contender.seed;
    }

    return contender.average === null ? null : Math.round(contender.average * 10_000) / 10_000;
}
