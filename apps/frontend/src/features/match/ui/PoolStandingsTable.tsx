import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMinus, faPlus, faRotateLeft } from "@fortawesome/free-solid-svg-icons";

import { usePoolStandings } from "@/features/match/model/usePoolStandings";
import { canBreakTie, formatAutomaticValue, tiebreakLabel } from "@/features/match/model/tiebreaks";
import TiebreakModal from "@/features/match/ui/TiebreakModal";
import DeleteConfirmButton from "@/shared/components/ui/DeleteConfirmButton";
import StatusIcon from "@/shared/components/ui/StatusIcon";
import type { Status } from "@/shared/components/ui/status";
import { btnPrimary, btnSecondary } from "@/styles/buttonStyles";

type PoolStandingsTableProps = {
  phaseGroupId: number;
  controls: boolean;
  tournamentId?: number;
  divisionId?: number;
};

const STATUS: Record<string, { status: Status; label: string }> = {
  incomplete: { status: "running", label: "Waiting for every match to be committed" },
  tiebreak_required: { status: "pending", label: "Tiebreak required" },
  ready: { status: "pending", label: "Ready" },
  completed: { status: "done", label: "Completed" },
};

const STEP = "inline-flex h-6 w-6 items-center justify-center rounded border border-ui-border text-[10px] text-ui-text-soft hover:bg-ui-selected disabled:cursor-not-allowed disabled:opacity-40";

export default function PoolStandingsTable({ phaseGroupId, controls, tournamentId, divisionId }: PoolStandingsTableProps) {
  const pool = usePoolStandings(phaseGroupId);
  const [tiebreakOpen, setTiebreakOpen] = useState(false);
  const standings = pool.standings;

  if (!standings) {
    return <p className="py-6 text-center text-sm text-ui-text-mute">{pool.loading ? "Loading standings…" : "No standings for this pool."}</p>;
  }

  const editable = controls && standings.status !== "completed";
  const status = STATUS[standings.status];
  const routeOf = (placement: number | null) => standings.advancementRules.find((rule) => rule.sourcePlacement === placement);
  const tiedPlayers = new Set(standings.ambiguousTies.flatMap((tie) => tie.playerIds));
  const canBreak = controls && standings.status === "tiebreak_required" && canBreakTie(standings.ambiguousTies, standings.tiebreaks);
  // Only a tiebreak can be redone here; a different result needs one of its matches reopened.
  const canReopen = controls && standings.status === "completed" && standings.tiebreaks.some((tiebreak) => !tiebreak.invalidated);

  return (
    <div className="flex flex-col gap-2">
      {canBreak ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-state-pending/30 bg-state-pending/10 px-3 py-2">
          <span className="text-sm text-ui-text-soft">A tied placement has different advancement destinations.</span>
          <button type="button" className={`${btnPrimary} text-sm`} onClick={() => setTiebreakOpen(true)}>
            Create tiebreak
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <StatusIcon status={status.status} className="h-3.5 w-3.5" />
          <span className="text-sm font-semibold text-ui-text">{status.label}</span>
          {canReopen && (
            <button
              type="button"
              className={`${btnSecondary} ml-auto text-sm`}
              title="Send the advanced players back and redo the pool tiebreak"
              onClick={() => void pool.reopenResult()}
            >
              <FontAwesomeIcon icon={faRotateLeft} className="mr-2 text-xs" />
              Re-open pool
            </button>
          )}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-ui-border bg-ui-row">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-ui-raised text-[10px] uppercase tracking-wider text-ui-text-mute">
              <th className="w-12 px-2 py-2.5 text-center font-semibold">Place</th>
              <th className="px-3 py-2.5 text-left font-semibold">Player</th>
              <th className="w-14 px-2 py-2.5 text-center font-semibold">Seed</th>
              <th className="w-16 px-2 py-2.5 text-center font-semibold">Songs</th>
              <th className="w-14 px-2 py-2.5 text-center font-semibold">Pts</th>
              {standings.tiebreaks.map((tiebreak) => (
                <th key={tiebreak.id} className="min-w-[120px] border-l border-ui-border bg-ui-selected/40 px-3 py-2.5 text-center font-semibold">
                  <div className="flex items-center justify-center gap-1.5">
                    <span>{tiebreakLabel(tiebreak)}</span>
                    {tiebreak.invalidated && <span className="text-state-failed">Invalid</span>}
                    {editable && (
                      <DeleteConfirmButton
                        onConfirm={() => pool.deleteTiebreak(tiebreak.id)}
                        title="Remove tiebreak"
                        confirmMessage={`Remove tiebreak ${tiebreak.sequence}?`}
                        confirmText="Remove"
                      />
                    )}
                  </div>
                </th>
              ))}
              <th className="border-l border-ui-border px-3 py-2.5 text-left font-semibold">Advances to</th>
            </tr>
          </thead>
          <tbody>
            {standings.rows.map((row) => {
              const route = routeOf(row.placement);
              const tied = row.player !== null && tiedPlayers.has(row.player.id);

              return (
                <tr key={row.entrantId} className={`border-t border-ui-separator ${tied ? "bg-state-pending/10" : ""}`}>
                  <td className="px-2 py-2 text-center font-bold text-ui-text-soft">{row.placement ?? "—"}</td>
                  <td className="px-3 py-2 font-semibold text-ui-text">{row.player?.playerName ?? row.name}</td>
                  <td className="px-2 py-2 text-center text-ui-text-soft">{row.seedNum ?? "—"}</td>
                  <td className="px-2 py-2 text-center text-ui-text-soft">{row.songsPlayed}</td>
                  <td className="px-2 py-2 text-center font-bold text-ui-text">{row.points}</td>
                  {standings.tiebreaks.map((tiebreak) => {
                    const standing = tiebreak.standings.find((candidate) => candidate.player.id === row.player?.id);
                    if (!standing) {
                      return <td key={tiebreak.id} className="border-l border-ui-border px-3 py-2 text-center text-ui-text-mute">—</td>;
                    }
                    if (tiebreak.kind === "automatic") {
                      return (
                        <td key={tiebreak.id} className="border-l border-ui-border bg-ui-selected/40 px-3 py-2 text-center font-bold text-ui-text-soft">
                          {formatAutomaticValue(tiebreak.algorithm, standing.value)}
                        </td>
                      );
                    }

                    const points = standing.value ?? 0;
                    return (
                      <td key={tiebreak.id} className="border-l border-ui-border bg-ui-selected/40 px-2 py-2 text-center">
                        {editable && !tiebreak.invalidated ? (
                          <div className="flex items-center justify-center gap-2">
                            <button type="button" className={STEP} disabled={points <= 0} title="Decrease" onClick={() => void pool.saveTiebreakPoints(tiebreak.id, standing.player.id, points - 1)}>
                              <FontAwesomeIcon icon={faMinus} />
                            </button>
                            <span className="w-6 text-center font-bold text-ui-text-soft">{points}</span>
                            <button type="button" className={STEP} title="Increase" onClick={() => void pool.saveTiebreakPoints(tiebreak.id, standing.player.id, points + 1)}>
                              <FontAwesomeIcon icon={faPlus} />
                            </button>
                          </div>
                        ) : (
                          <span className="font-bold text-ui-text-soft">{points}</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="border-l border-ui-border px-3 py-2 text-ui-text-soft">
                    {tied ? <span className="text-state-pending">Held by the tie</span> : route ? `${route.targetName ?? route.targetKind} · slot ${route.targetSlot}` : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <TiebreakModal
        open={tiebreakOpen}
        owner={{ kind: "phase_group", standings }}
        tournamentId={tournamentId}
        divisionId={divisionId}
        onClose={() => setTiebreakOpen(false)}
        onCreate={(playerIds, _songId, algorithm) => pool.createTiebreak(playerIds, algorithm)}
      />
    </div>
  );
}
