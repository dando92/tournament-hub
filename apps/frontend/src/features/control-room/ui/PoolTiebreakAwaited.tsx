import { Link } from "react-router-dom";
import type { ScheduleDto } from "@tournament-hub/contracts";

import { divisionIdOf, phaseIdOf } from "@/features/schedule/model/scheduleContext";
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

    const divisionId = divisionIdOf(divisions, phaseGroupId);
    const phaseId = phaseIdOf(divisions, phaseGroupId);

    return (
        <span className="mt-2 flex flex-wrap items-center gap-2">
            <PoolTiebreakButton phaseGroupId={phaseGroupId} tournamentId={tournamentId} divisionId={divisionId ?? undefined} />
            {divisionId && phaseId && (
                <Link className="text-xs underline" to={`/tournament/${tournamentId}/division/${divisionId}/phase/${phaseId}/pool/${phaseGroupId}?pool=${phaseGroupId}&view=standings`}>
                    Open pool
                </Link>
            )}
        </span>
    );
}
