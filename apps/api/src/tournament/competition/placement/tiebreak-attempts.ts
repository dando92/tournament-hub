import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Player, Song, Tiebreak, TiebreakStanding } from '@tournament-hub/persistence';
import type { MatchPlacementTieDto, TiebreakAlgorithm, TiebreakKind } from '@tournament-hub/contracts';

import { TiebreakPlacementInput } from '@tournament/competition/placement/placement.resolver';

// An attempt as an entity or as a projected row: both are resolved the same way.
export type AttemptRecord = {
    id?: number;
    sequence: number;
    invalidated: boolean;
    kind: TiebreakKind;
    standings?: Array<{ player: { id: number }; score?: { percentage: number | string; isFailed: boolean } | null; value?: number | string | null }>;
};

export type AttemptRequest = {
    song: Song | null;
    algorithm: TiebreakAlgorithm | null;
};

function sameIds(left: number[], right: number[]): boolean {
    const ids = new Set(right);

    return left.length === right.length && left.every((id) => ids.has(id));
}

function numberOrNull(value: number | string | null | undefined): number | null {
    return value === null || value === undefined ? null : Number(value);
}

export function isAttemptComplete(tiebreak: AttemptRecord): boolean {
    const standings = tiebreak.standings ?? [];
    if (standings.length < 2) {
        return false;
    }
    if (tiebreak.kind === 'automatic') {
        return true;
    }

    return tiebreak.kind === 'song' ? standings.every((standing) => Boolean(standing.score)) : standings.some((standing) => Number(standing.value ?? 0) > 0);
}

export function attemptInputs(tiebreaks: AttemptRecord[]): TiebreakPlacementInput[] {
    return tiebreaks.map((tiebreak) => ({
        id: tiebreak.id ?? 0,
        sequence: tiebreak.sequence,
        invalidated: tiebreak.invalidated,
        complete: isAttemptComplete(tiebreak),
        entries: (tiebreak.standings ?? []).map((standing) => ({
            playerId: standing.player.id,
            value: tiebreak.kind === 'song' ? Number(standing.score?.percentage ?? 0) : numberOrNull(standing.value),
            isFailed: tiebreak.kind === 'song' ? standing.score?.isFailed ?? null : null,
        })),
    }));
}

// `values` carries what an automatic algorithm computed for each player.
export function openAttempt(existing: Tiebreak[], ties: MatchPlacementTieDto[], players: Player[], request: AttemptRequest, values?: Map<number, number | null>): Tiebreak {
    const requested = players.map((player) => player.id);
    if (!ties.some((tie) => sameIds(tie.playerIds, requested))) {
        throw new BadRequestException('A tiebreak must contain exactly one currently ambiguous tied group');
    }
    if (existing.some((candidate) => !candidate.invalidated && !isAttemptComplete(candidate))) {
        throw new BadRequestException('Complete or remove the current tiebreak before adding another');
    }

    const tiebreak = new Tiebreak();
    tiebreak.sequence = existing.reduce((maximum, candidate) => Math.max(maximum, candidate.sequence), 0) + 1;
    tiebreak.invalidated = false;
    tiebreak.kind = request.song ? 'song' : request.algorithm ? 'automatic' : 'manual';
    tiebreak.algorithm = request.song ? null : request.algorithm;
    tiebreak.song = request.song;
    tiebreak.standings = players.map((player) => {
        const standing = new TiebreakStanding();
        standing.player = player;
        standing.score = null;
        standing.value = tiebreak.kind === 'song' ? null : tiebreak.kind === 'automatic' ? values?.get(player.id) ?? null : 0;

        return standing;
    });

    return tiebreak;
}

export function attemptOf(tiebreaks: Tiebreak[], tiebreakId: number, owner: string): Tiebreak {
    const tiebreak = tiebreaks.find((candidate) => candidate.id === tiebreakId);
    if (!tiebreak) {
        throw new NotFoundException(`Tiebreak with id ${tiebreakId} not found in ${owner}`);
    }

    return tiebreak;
}

export function attemptStandingOf(tiebreak: Tiebreak, playerId: number): TiebreakStanding {
    const standing = (tiebreak.standings ?? []).find((candidate) => candidate.player?.id === playerId);
    if (!standing) {
        throw new BadRequestException(`Player ${playerId} does not participate in tiebreak ${tiebreak.id}`);
    }

    return standing;
}

export function stateAttemptValue(tiebreak: Tiebreak, playerId: number, value: number): void {
    if (tiebreak.invalidated) {
        throw new BadRequestException(`Tiebreak ${tiebreak.id} is invalidated`);
    }
    if (tiebreak.kind !== 'manual') {
        throw new BadRequestException(`Tiebreak ${tiebreak.id} is not scored by hand`);
    }

    const standing = attemptStandingOf(tiebreak, playerId);
    standing.score = null;
    standing.value = value;
}

export function clearAttemptStanding(tiebreak: Tiebreak, playerId: number): void {
    if (tiebreak.kind === 'automatic') {
        throw new BadRequestException(`Tiebreak ${tiebreak.id} is computed and cannot be edited`);
    }

    const standing = attemptStandingOf(tiebreak, playerId);
    standing.score = null;
    standing.value = tiebreak.kind === 'song' ? null : 0;
}

export function invalidateAttempts(tiebreaks: Tiebreak[]): void {
    tiebreaks.forEach((tiebreak) => {
        tiebreak.invalidated = true;
    });
}
