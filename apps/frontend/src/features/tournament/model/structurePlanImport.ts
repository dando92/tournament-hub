import type { StructurePlan, StructurePlanAppliedDto } from '@tournament-hub/contracts';

import { planNodesOfKind } from '@/features/tournament/model/structurePlan';

export type PlanDivisionSummary = { localId: string; name: string; playerCount: number; matchCount: number };

export function parseStructurePlan(text: string): StructurePlan {
    const parsed = parseJson(text);
    if (!Array.isArray(parsed?.nodes) || !Array.isArray(parsed?.routes)) {
        throw new Error('The file is not a structure plan: it has no nodes and routes.');
    }

    return { source: { kind: 'manual' }, basedOn: [], ...parsed } as StructurePlan;
}

export function planDivisionSummaries(plan: StructurePlan): PlanDivisionSummary[] {
    return planNodesOfKind(plan, 'division').map((division) => {
        const phases = new Set(planNodesOfKind(plan, 'phase').filter((phase) => phase.parentLocalId === division.localId).map((phase) => phase.localId));
        const pools = new Set(planNodesOfKind(plan, 'phaseGroup').filter((pool) => phases.has(pool.parentLocalId ?? '')).map((pool) => pool.localId));

        return {
            localId: division.localId,
            name: division.name,
            playerCount: planNodesOfKind(plan, 'entrant').filter((entrant) => entrant.parentLocalId === division.localId).length,
            matchCount: planNodesOfKind(plan, 'match').filter((match) => pools.has(match.parentLocalId ?? '')).length,
        };
    });
}

export function importProblems(tournamentId: number | undefined, plan: StructurePlan | null): string[] {
    if (!tournamentId) {
        return ['Open a tournament before importing into it.'];
    }

    return plan ? [] : ['Choose a structure plan file.'];
}

export function firstImportedDivision(plan: StructurePlan, applied: StructurePlanAppliedDto): number | null {
    const [division] = planNodesOfKind(plan, 'division');

    return division ? applied.rowIdByLocalId[division.localId] : null;
}

function parseJson(text: string): Partial<StructurePlan> | null {
    try {
        return JSON.parse(text);
    } catch {
        throw new Error('The file is not valid JSON.');
    }
}
