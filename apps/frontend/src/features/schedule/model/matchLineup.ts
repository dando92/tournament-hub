import type { AdvancementRuleDto, MatchSummaryDto } from "@tournament-hub/contracts";

import { toOrdinal } from "@/shared/utils";

export type MatchLineupPreview = {
    winnerName: string | null;
    playerNames: string[];
    pendingSources: string[];
};

export function previewLineup(match: MatchSummaryDto): MatchLineupPreview {
    const playerNames = (match.entrants ?? []).flatMap((entrant) =>
        entrant.type === "player" ? [entrant.player?.playerName ?? entrant.name] : [entrant.name],
    );

    return {
        winnerName: match.winner?.playerName ?? null,
        playerNames,
        pendingSources: (match.incomingRules ?? []).slice(playerNames.length).map(sourceLabel),
    };
}

export function sourceLabel(rule: AdvancementRuleDto): string {
    return `${toOrdinal(rule.sourcePlacement)} from ${rule.sourceName ?? `${rule.sourceKind === "match" ? "Match" : "Pool"} ${rule.sourceId}`}`;
}
