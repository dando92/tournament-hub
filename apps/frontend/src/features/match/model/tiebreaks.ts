import type { MatchPlacementTieDto, TiebreakAlgorithm, TiebreakDto } from '@tournament-hub/contracts';
import type { Match } from '@/features/match/model/types';

export type TiebreakOwnerKind = 'match' | 'phase_group';

export type AlgorithmOption = {
    id: TiebreakAlgorithm;
    name: string;
    description: string;
    owners: TiebreakOwnerKind[];
    unavailableReason: string;
};

export const TIEBREAK_ALGORITHMS: AlgorithmOption[] = [
    {
        id: 'MatchAveragePercentage',
        name: 'Match average',
        description: 'Mean of the percentages each player did not fail, over the counted rounds of this match.',
        owners: ['match'],
        unavailableReason: 'Match average needs one match: the players of a pool played different songs.',
    },
    {
        id: 'DivisionSeed',
        name: 'Division seed',
        description: 'The division seed of each player; the lower seed wins.',
        owners: ['match', 'phase_group'],
        unavailableReason: '',
    },
];

export function algorithmName(algorithm: TiebreakAlgorithm | null | undefined): string {
    return TIEBREAK_ALGORITHMS.find((option) => option.id === algorithm)?.name ?? 'Automatic';
}

export function tiebreakLabel(tiebreak: TiebreakDto, displayTitle: (title: string) => string = (title) => title): string {
    if (tiebreak.kind === 'automatic') {
        return `TB ${tiebreak.sequence} · ${algorithmName(tiebreak.algorithm)}`;
    }

    return `TB ${tiebreak.sequence} · ${tiebreak.song ? displayTitle(tiebreak.song.title) : 'By hand'}`;
}

// Automatic values are stored higher-wins; a seed is shown as the seed itself.
export function formatAutomaticValue(algorithm: TiebreakAlgorithm | null, value: number | null): string {
    if (value === null) {
        return '—';
    }

    return algorithm === 'DivisionSeed' ? `Seed ${-value}` : `${value.toFixed(2)}%`;
}

export function isTiebreakSettled(tiebreak: TiebreakDto): boolean {
    const standings = tiebreak.standings ?? [];
    if (standings.length < 2) {
        return false;
    }
    if (tiebreak.kind === 'automatic') {
        return true;
    }

    return tiebreak.kind === 'song'
        ? standings.every((standing) => Boolean(standing.score))
        : standings.some((standing) => (standing.value ?? 0) > 0);
}

function sameIds(left: number[], right: number[]): boolean {
    if (left.length !== right.length) {
        return false;
    }

    const ids = new Set(right);

    return left.every((id) => ids.has(id));
}

export function openTiesOf(ambiguousTies: MatchPlacementTieDto[], tiebreaks: TiebreakDto[]): MatchPlacementTieDto[] {
    const attempts = tiebreaks.filter((tiebreak) => !tiebreak.invalidated);

    return ambiguousTies.filter((tie) => !attempts.some((attempt) => sameIds(attempt.standings.map((standing) => standing.player.id), tie.playerIds)));
}

export function canBreakTie(ambiguousTies: MatchPlacementTieDto[], tiebreaks: TiebreakDto[]): boolean {
    if (openTiesOf(ambiguousTies, tiebreaks).length === 0) {
        return false;
    }

    return !tiebreaks.some((tiebreak) => !tiebreak.invalidated && !isTiebreakSettled(tiebreak));
}

export function openTies(match: Match): MatchPlacementTieDto[] {
    return openTiesOf(match.resultState.ambiguousTies, match.tiebreaks ?? []);
}

export function canCreateTiebreak(match: Match): boolean {
    return canBreakTie(match.resultState.ambiguousTies, match.tiebreaks ?? []);
}
