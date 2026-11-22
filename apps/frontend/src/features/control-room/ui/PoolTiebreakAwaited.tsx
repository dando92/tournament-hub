import { Link } from "react-router-dom";
import type { ScheduleDto } from "@tournament-hub/contracts";

import type { TournamentDivisionOption } from "@/features/tournament/model/types";
import PoolTiebreakButton from "@/features/match/ui/PoolTiebreakButton";

type Props = {
    schedule: ScheduleDto;
    tournamentId: number;
    divisions: TournamentDivisionOption[];
};

// A schedule held by a pool tie can be released from where it is reported.
export default function PoolTiebreakAwaited({ schedule, tournamentId, divisions }: Props) {
    const phaseGroupId = schedule.staleDetails?.phaseGroupId;
    if (schedule.staleCode !== "SOURCE_AWAITING_TIEBREAK" || !phaseGroupId) {
        return null;
    }

    const division = divisions.find((candidate) => candidate.phases.some((phase) => phase.phaseGroups?.some((pool) => pool.id === phaseGroupId)));
    const phase = division?.phases.find((candidate) => candidate.phaseGroups?.some((pool) => pool.id === phaseGroupId));

    return (
        <span className="mt-2 flex flex-wrap items-center gap-2">
            <PoolTiebreakButton phaseGroupId={phaseGroupId} tournamentId={tournamentId} divisionId={division?.id} />
            {division && phase && (
                <Link className="text-xs underline" to={`/tournament/${tournamentId}/division/${division.id}/phase/${phase.id}/pool/${phaseGroupId}?pool=${phaseGroupId}&view=standings`}>
                    Open pool
                </Link>
            )}
        </span>
    );
}
