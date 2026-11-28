import { canBreakTie } from '@/features/match/model/tiebreaks';
import type { PoolStandings } from '@/features/match/model/types';

export type PoolStandingsView = {
    editable: boolean;
    canBreak: boolean;
    canReopen: boolean;
    tiedPlayerIds: Set<number>;
    destinationOf: (placement: number | null) => string | null;
};

export function poolStandingsView(standings: PoolStandings, controls: boolean): PoolStandingsView {
    return {
        editable: controls && standings.status !== 'completed',
        canBreak: controls && standings.status === 'tiebreak_required' && canBreakTie(standings.ambiguousTies, standings.tiebreaks),
        // Only a tiebreak can be redone here; a different result needs one of its matches reopened.
        canReopen: controls && standings.status === 'completed' && standings.tiebreaks.some((tiebreak) => !tiebreak.invalidated),
        tiedPlayerIds: new Set(standings.ambiguousTies.flatMap((tie) => tie.playerIds)),
        destinationOf: (placement) => {
            const rule = standings.advancementRules.find((candidate) => candidate.sourcePlacement === placement);
            return rule ? `${rule.targetName ?? rule.targetKind} · slot ${rule.targetSlot}` : null;
        },
    };
}
