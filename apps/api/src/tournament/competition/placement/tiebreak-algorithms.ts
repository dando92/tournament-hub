import { BadRequestException } from '@nestjs/common';
import type { TiebreakAlgorithm, TiebreakOwnerKind } from '@tournament-hub/contracts';

export type TiebreakEvidence = {
    playerId: number;
    averagePercentage: number | null;
    seed: number | null;
};

type AlgorithmDefinition = {
    owners: TiebreakOwnerKind[];
    valueOf: (evidence: TiebreakEvidence) => number | null;
};

// Higher value wins. A missing value ranks last.
const DEFINITIONS: Record<TiebreakAlgorithm, AlgorithmDefinition> = {
    MatchAveragePercentage: {
        owners: ['match'],
        valueOf: (evidence) => (evidence.averagePercentage === null ? null : Math.round(evidence.averagePercentage * 10_000) / 10_000),
    },
    DivisionSeed: {
        owners: ['match', 'phase_group'],
        valueOf: (evidence) => (evidence.seed === null ? null : -evidence.seed),
    },
};

export const TIEBREAK_ALGORITHMS = Object.keys(DEFINITIONS) as TiebreakAlgorithm[];

export function assertAlgorithmApplies(algorithm: string, owner: TiebreakOwnerKind): TiebreakAlgorithm {
    if (!TIEBREAK_ALGORITHMS.includes(algorithm as TiebreakAlgorithm)) {
        throw new BadRequestException(`Unknown tiebreak algorithm ${algorithm}`);
    }
    if (!DEFINITIONS[algorithm as TiebreakAlgorithm].owners.includes(owner)) {
        throw new BadRequestException(`Tiebreak algorithm ${algorithm} does not apply to a ${owner === 'match' ? 'match' : 'pool'}`);
    }

    return algorithm as TiebreakAlgorithm;
}

export function computeTiebreakValues(algorithm: TiebreakAlgorithm, evidence: TiebreakEvidence[]): Map<number, number | null> {
    const { valueOf } = DEFINITIONS[algorithm];

    return new Map(evidence.map((entry) => [entry.playerId, valueOf(entry)]));
}
