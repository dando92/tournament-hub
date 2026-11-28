import { formatAutomaticValue, TIEBREAK_ALGORITHMS, type AlgorithmOption } from "@/features/match/model/tiebreaks";
import { POOL_SONG_REASON, type TiebreakMode, type TiebreakOwner } from "@/features/match/model/tiebreakProposal";
import { TiebreakAlgorithm } from "@/features/match/model/types";
import { useTiebreakModal } from "@/features/match/model/useTiebreakModal";
import SongRollPanel from "@/features/song/ui/SongRollPanel";
import FormModal from "@/shared/components/ui/FormModal";
import Select from "@/shared/components/ui/Select";
import { displaySongTitle } from "@/features/song/model/songTitle";

type Props = {
  open: boolean;
  owner: TiebreakOwner;
  tournamentId?: number;
  divisionId?: number;
  onClose: () => void;
  onCreate: (playerIds: number[], songId?: number, algorithm?: TiebreakAlgorithm) => Promise<void>;
};

export default function TiebreakModal({ open, owner, tournamentId, divisionId, onClose, onCreate }: Props) {
  const { isPool, ties, tie, tied, tieIndex, setTieIndex, mode, setMode, algorithm, setAlgorithm, songs, songGroups, songId, setSongId, roll, preview, validate, confirm } =
    useTiebreakModal({ open, owner, tournamentId, divisionId, onCreate });
  const unavailable = (option: AlgorithmOption) => !option.owners.includes(owner.kind);

  const methods: Array<{ value: TiebreakMode; label: string; disabledReason: string | null }> = [
    { value: "song", label: "Song", disabledReason: isPool ? POOL_SONG_REASON : null },
    { value: "roll", label: "By roll", disabledReason: isPool ? POOL_SONG_REASON : null },
    { value: "manual", label: "By hand", disabledReason: null },
    { value: "automatic", label: "Automatic", disabledReason: null },
  ];

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={owner.kind === "phase_group" ? `Break the tie in ${owner.standings.name}` : "Create tiebreak"}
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
                {preview.order.map(({ contender, value }, index) => (
                  <li key={contender.playerId} className="flex justify-between gap-3">
                    <span>
                      {(tie?.fromPlacement ?? 1) + index}. {contender.name}
                    </span>
                    <span className="text-ui-text-soft">{formatAutomaticValue(algorithm, value)}</span>
                  </li>
                ))}
              </ol>
              {preview.stillTied && <p className="mt-1 text-xs text-state-pending">Equal values leave part of the group tied; another attempt can address it.</p>}
            </div>
          </>
        )}
      </div>
    </FormModal>
  );
}
