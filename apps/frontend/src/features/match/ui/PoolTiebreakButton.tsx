import { useState } from "react";
import { usePoolStandings } from "@/features/match/model/usePoolStandings";
import TiebreakModal from "@/features/match/ui/TiebreakModal";
import { btnPrimary, btnRowAction } from "@/styles/buttonStyles";

type PoolTiebreakButtonProps = {
  phaseGroupId: number;
  tournamentId?: number;
  divisionId?: number;
  className?: string;
  // "row" matches the Tiebreak action of a match row in a list.
  appearance?: "button" | "row";
};

// Opens the tiebreak dialog for a pool wherever its tie is reported.
export default function PoolTiebreakButton({ phaseGroupId, tournamentId, divisionId, className = "", appearance = "button" }: PoolTiebreakButtonProps) {
  const [open, setOpen] = useState(false);
  const pool = usePoolStandings(phaseGroupId, open);

  return (
    <>
      <button type="button" className={`${appearance === "row" ? btnRowAction : `${btnPrimary} text-xs`} ${className}`} onClick={() => setOpen(true)}>
        {appearance === "row" ? "Tiebreak" : "Create tiebreak"}
      </button>
      {pool.standings && (
        <TiebreakModal
          open={open}
          owner={{ kind: "phase_group", standings: pool.standings }}
          tournamentId={tournamentId}
          divisionId={divisionId}
          onClose={() => setOpen(false)}
          onCreate={(playerIds, _songId, algorithm) => pool.createTiebreak(playerIds, algorithm)}
        />
      )}
    </>
  );
}
