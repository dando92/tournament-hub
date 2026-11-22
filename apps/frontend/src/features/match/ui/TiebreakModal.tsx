import { useEffect, useMemo, useState } from "react";
import type { MatchPlacementTieDto } from "@tournament-hub/contracts";

import { Match, PoolStandings, TiebreakAlgorithm } from "@/features/match/model/types";
import { formatAutomaticValue, openTiesOf, TIEBREAK_ALGORITHMS, type AlgorithmOption } from "@/features/match/model/tiebreaks";
import { countedRoundsOf } from "@/features/match/model/matchStatus";
import { listSongs } from "@/features/song/api/song.api";
import { Song } from "@/features/song/model/types";
import { useSongRoll } from "@/features/song/model/useSongRoll";
import SongRollPanel from "@/features/song/ui/SongRollPanel";
import FormModal from "@/shared/components/ui/FormModal";
import Select from "@/shared/components/ui/Select";
import { displaySongTitle } from "@/features/song/model/songTitle";

export type TiebreakOwner = { kind: "match"; match: Match } | { kind: "phase_group"; standings: PoolStandings };

type Props = {
  open: boolean;
  owner: TiebreakOwner;
  tournamentId?: number;
  divisionId?: number;
  onClose: () => void;
  onCreate: (playerIds: number[], songId?: number, algorithm?: TiebreakAlgorithm) => Promise<void>;
};

type Mode = "song" | "roll" | "manual" | "automatic";

type Contender = { playerId: number; name: string; seed: number | null; average: number | null };

const POOL_SONG_REASON = "A pool cannot play a song yet: its attempt has no way to reach a cabinet.";

function contendersOf(owner: TiebreakOwner): Map<number, Contender> {
  if (owner.kind === "phase_group") {
    return new Map(owner.standings.rows.filter((row) => row.player).map((row) => [row.player!.id, { playerId: row.player!.id, name: row.player!.playerName, seed: row.seedNum, average: null }]));
  }

  const rounds = countedRoundsOf(owner.match);
  return new Map(owner.match.entrants.flatMap((entrant) => {
    const player = entrant.participants?.[0]?.player;
    if (!player) return [];

    const percentages = rounds
      .flatMap((round) => round.standings.filter((standing) => standing.player.id === player.id && standing.score && !standing.score.isFailed))
      .map((standing) => Number(standing.score!.percentage));
    const average = percentages.length === 0 ? null : percentages.reduce((total, value) => total + value, 0) / percentages.length;

    return [[player.id, { playerId: player.id, name: player.playerName, seed: entrant.seedNum ?? null, average }] as const];
  }));
}

function valueOf(algorithm: TiebreakAlgorithm, contender: Contender): number | null {
  if (algorithm === "DivisionSeed") return contender.seed === null ? null : -contender.seed;

  return contender.average === null ? null : Math.round(contender.average * 10_000) / 10_000;
}

export default function TiebreakModal({ open, owner, tournamentId, divisionId, onClose, onCreate }: Props) {
  const isPool = owner.kind === "phase_group";
  const [tieIndex, setTieIndex] = useState(0);
  const [mode, setMode] = useState<Mode>(isPool ? "automatic" : "song");
  const [algorithm, setAlgorithm] = useState<TiebreakAlgorithm>(isPool ? "DivisionSeed" : "MatchAveragePercentage");
  const [songs, setSongs] = useState<Song[]>([]);
  const [songId, setSongId] = useState<number | null>(null);
  const songGroups = useMemo(() => [...new Set(songs.map((song) => song.group))], [songs]);
  const roll = useSongRoll({ open: open && !isPool, divisionId, matchId: owner.kind === "match" ? owner.match.id : undefined, tournamentId, songGroups });
  const ties: MatchPlacementTieDto[] = owner.kind === "match"
    ? openTiesOf(owner.match.resultState.ambiguousTies, owner.match.tiebreaks ?? [])
    : openTiesOf(owner.standings.ambiguousTies, owner.standings.tiebreaks);
  const contenders = useMemo(() => contendersOf(owner), [owner]);

  useEffect(() => {
    if (!open) return;
    setTieIndex(0);
    setMode(isPool ? "automatic" : "song");
    setAlgorithm(isPool ? "DivisionSeed" : "MatchAveragePercentage");
    if (isPool) return;
    listSongs(tournamentId)
      .then((catalog) => {
        setSongs(catalog);
        setSongId(catalog[0]?.id ?? null);
      })
      .catch(() => {
        setSongs([]);
        setSongId(null);
      });
  }, [open, tournamentId, isPool]);

  const tie = ties[tieIndex] ?? null;
  const tied = (tie?.playerIds ?? []).map((playerId) => contenders.get(playerId) ?? { playerId, name: `Player ${playerId}`, seed: null, average: null });
  const unavailable = (option: AlgorithmOption) => !option.owners.includes(owner.kind);

  const preview = mode === "automatic"
    ? [...tied]
        .map((contender) => ({ contender, value: valueOf(algorithm, contender) }))
        .sort((left, right) => (right.value ?? -Infinity) - (left.value ?? -Infinity) || left.contender.playerId - right.contender.playerId)
    : [];
  const stillTied = preview.length > 1 && new Set(preview.map((entry) => entry.value)).size < preview.length;

  const validate = () => {
    const errors: string[] = [];
    if (!tie) {
      errors.push("There is no tied placement left to resolve.");
    }
    if (mode === "song" && songId === null) {
      errors.push("Choose the song that breaks the tie.");
    }
    if (mode === "roll") {
      if (roll.drawnSongIds.length === 0) {
        errors.push("Roll the song before creating the tiebreak.");
      } else if (roll.drawnSongIds.length > 1) {
        errors.push("A tiebreak is played on one song: take the others out of the draw.");
      }
    }

    return errors;
  };

  const confirm = () => {
    if (mode === "automatic") return onCreate(tie!.playerIds, undefined, algorithm);
    if (mode === "song") return onCreate(tie!.playerIds, songId ?? undefined);
    if (mode === "roll") return onCreate(tie!.playerIds, roll.drawnSongIds[0]);

    return onCreate(tie!.playerIds);
  };

  const methods: Array<{ value: Mode; label: string; disabledReason: string | null }> = [
    { value: "song", label: "Song", disabledReason: isPool ? POOL_SONG_REASON : null },
    { value: "roll", label: "By roll", disabledReason: isPool ? POOL_SONG_REASON : null },
    { value: "manual", label: "By hand", disabledReason: null },
    { value: "automatic", label: "Automatic", disabledReason: null },
  ];

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={isPool ? `Break the tie in ${owner.standings.name}` : "Create tiebreak"}
      confirmText={mode === "automatic" ? "Apply tiebreak" : "Create tiebreak"}
      validate={validate}
      onConfirm={confirm}
      failureFallback="The tiebreak could not be created."
      maxWidth="max-w-lg"
    >
      <div className="flex flex-col gap-4 text-sm text-ui-text">
        {ties.length > 1 && (
          <label className="flex flex-col gap-1.5">
            <span className="font-semibold">Tied placement</span>
            <Select
              value={tieIndex}
              onChange={setTieIndex}
              options={ties.map((candidate, index) => ({
                value: index,
                label: `Places ${candidate.fromPlacement}–${candidate.toPlacement}`,
              }))}
            />
          </label>
        )}

        {tie && (
          <div>
            <div className="mb-1 font-semibold">
              Players · places {tie.fromPlacement}–{tie.toPlacement}
            </div>
            <div className="text-ui-text-soft">{tied.map((contender) => contender.name).join(" · ")}</div>
          </div>
        )}

        <fieldset>
          <legend className="mb-2 font-semibold">Resolution method</legend>
          <div className="flex flex-wrap gap-x-4">
            {methods.map((method) => (
              <label
                key={method.value}
                className={`flex min-h-11 items-center gap-2 ${method.disabledReason ? "cursor-not-allowed text-ui-text-mute" : ""}`}
                title={method.disabledReason ?? undefined}
              >
                <input type="radio" checked={mode === method.value} disabled={Boolean(method.disabledReason)} onChange={() => setMode(method.value)} />
                {method.label}
              </label>
            ))}
          </div>
          {isPool && <p className="text-xs text-ui-text-mute">{POOL_SONG_REASON}</p>}
        </fieldset>

        {mode === "song" && (
          <label className="flex flex-col gap-1.5">
            <span className="font-semibold">Song</span>
            <Select
              value={songId}
              onChange={setSongId}
              options={songs.map((song) => ({ value: song.id, label: displaySongTitle(song.title) }))}
              placeholder="No songs available"
            />
          </label>
        )}

        {mode === "roll" && <SongRollPanel roll={roll} songGroups={songGroups} allowWarmUps={false} />}

        {mode === "automatic" && (
          <>
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-2 font-semibold">Algorithm</legend>
              {TIEBREAK_ALGORITHMS.map((option) => (
                <label key={option.id} className={`flex items-start gap-2 rounded px-1 py-1.5 ${unavailable(option) ? "cursor-not-allowed text-ui-text-mute" : ""}`}>
                  <input
                    type="radio"
                    className="mt-1"
                    checked={algorithm === option.id}
                    disabled={unavailable(option)}
                    onChange={() => setAlgorithm(option.id)}
                  />
                  <span>
                    <span className="font-semibold">{option.name}</span>
                    <span className="block text-xs text-ui-text-mute">{unavailable(option) ? option.unavailableReason : option.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="rounded border border-dashed border-ui-border-strong px-3 py-2">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-ui-text-mute">Resulting order</div>
              <ol className="flex flex-col gap-0.5">
                {preview.map(({ contender, value }, index) => (
                  <li key={contender.playerId} className="flex justify-between gap-3">
                    <span>
                      {(tie?.fromPlacement ?? 1) + index}. {contender.name}
                    </span>
                    <span className="text-ui-text-soft">{formatAutomaticValue(algorithm, value)}</span>
                  </li>
                ))}
              </ol>
              {stillTied && <p className="mt-1 text-xs text-state-pending">Equal values leave part of the group tied; another attempt can address it.</p>}
            </div>
          </>
        )}
      </div>
    </FormModal>
  );
}
