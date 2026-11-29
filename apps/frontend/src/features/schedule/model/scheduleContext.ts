import type { TournamentDivisionOption } from "@/features/tournament/model/types";


export function divisionIdOf(divisions: TournamentDivisionOption[], phaseGroupId: number): number | null {
    return divisions.find((division) => division.phases.some((phase) => phase.phaseGroups?.some((pool) => pool.id === phaseGroupId)))?.id ?? null;
}

export function phaseIdOf(divisions: TournamentDivisionOption[], phaseGroupId: number): number | null {
    return divisions.flatMap((division) => division.phases).find((phase) => phase.phaseGroups?.some((pool) => pool.id === phaseGroupId))?.id ?? null;
}

export type CompetitionAddress = { division: string; phaseId: number; phase: string; pool: string };

export function competitionAddress(divisions: TournamentDivisionOption[], phaseGroupId: number): CompetitionAddress | null {
    for (const division of divisions) {
        for (const phase of division.phases) {
            const pool = phase.phaseGroups?.find((candidate) => candidate.id === phaseGroupId);
            if (pool) {
                return { division: division.name, phaseId: phase.id, phase: phase.name, pool: pool.name };
            }
        }
    }

    return null;
}

export function competitionAddressLabel(divisions: TournamentDivisionOption[], phaseGroupId: number): string {
    const address = competitionAddress(divisions, phaseGroupId);

    return address ? `${address.division} · ${address.phase} · ${address.pool}` : "Tournament match";
}
