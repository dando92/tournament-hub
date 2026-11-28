import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { MatchSummaryDto, ScheduleDto } from '@tournament-hub/contracts';

import { poolRoutes } from '@/features/control-room/model/scheduleQueue';
import { queueEndLabel, scheduleCandidates, scheduleDraftProblems } from '@/features/control-room/model/scheduleQueueView';
import { useSaveSchedule } from '@/features/control-room/model/useManageSchedule';
import { useScheduleDraft } from '@/features/control-room/model/useScheduleDraft';
import MinutesInput from '@/features/control-room/ui/MinutesInput';
import ScheduleMatchTree from '@/features/control-room/ui/ScheduleMatchTree';
import ScheduleQueueEditor from '@/features/control-room/ui/ScheduleQueueEditor';
import { useSchedules } from '@/features/schedule/model/useSchedules';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';
import { tournamentPagePath } from '@/features/tournament/model/treeSelection';
import ConfirmModal from '@/shared/components/ui/ConfirmModal';
import ModalErrors from '@/shared/components/ui/ModalErrors';
import { btnDanger, btnPrimary, btnSecondary, focusRing } from '@/styles/buttonStyles';

type Props = {
    tournamentId: number;
    divisions: TournamentDivisionOption[];
    schedule: ScheduleDto | null;
    unassigned: MatchSummaryDto[];
};

export default function ScheduleDraftForm({ tournamentId, divisions, schedule, unassigned }: Props) {
    const navigate = useNavigate();
    const room = useSchedules(tournamentId);
    const { saving, save: saveDraft, remove } = useSaveSchedule(tournamentId, schedule);
    const draft = useScheduleDraft(schedule, divisions);
    const [loadedMatches] = useState(() => (schedule?.entries ?? []).map((entry) => entry.match));
    const [alternatePools, setAlternatePools] = useState(false);
    const [dragged, setDragged] = useState<MatchSummaryDto[]>([]);
    const [errors, setErrors] = useState<string[]>([]);
    const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
    const dragStart = useRef<number>();
    const routes = useMemo(() => poolRoutes(divisions), [divisions]);
    const startMs = draft.startsAt ? new Date(draft.startsAt).getTime() : null;
    const endLabel = queueEndLabel(draft.entries, startMs);

    const { matches, reasonById } = useMemo(
        () => scheduleCandidates([...unassigned, ...loadedMatches], room.schedules.filter((other) => other.id !== schedule?.id), draft.entries),
        [unassigned, loadedMatches, room.schedules, schedule, draft.entries],
    );

    function beginDrag(event: DragEvent, carried: MatchSummaryDto[]) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', carried.map((match) => match.name).join(', '));
        // Chrome cancels a drag whose source changes while dragstart is still being handled.
        dragStart.current = window.setTimeout(() => setDragged(carried), 0);
    }

    function endDrag() {
        window.clearTimeout(dragStart.current);
        setDragged([]);
    }

    function leave(selectedId?: number) {
        const path = tournamentPagePath(tournamentId, 'control-room');
        navigate(selectedId ? `${path}?schedule=${selectedId}` : path);
    }

    async function save() {
        const problems = scheduleDraftProblems(draft, !schedule);
        setErrors(problems);
        if (problems.length > 0) {
            return;
        }
        const result = await saveDraft(draft);
        if ('errors' in result) {
            setErrors(result.errors);
            return;
        }
        leave(result.id);
    }

    return (
        <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <h1 className="hidden min-w-0 flex-1 truncate text-lg font-bold text-ui-text sm:block">{schedule ? 'Manage schedule' : 'New schedule'}</h1>
                {schedule && (
                    <button type="button" className={btnDanger} disabled={saving} onClick={() => setConfirm('delete')}>
                        Delete
                    </button>
                )}
                <button type="button" className={btnSecondary} disabled={saving} onClick={() => (draft.dirty ? setConfirm('discard') : leave(schedule?.id))}>
                    Cancel
                </button>
                <button type="button" className={btnPrimary} disabled={saving} onClick={() => void save()}>
                    {schedule ? 'Save schedule' : 'Create schedule'}
                </button>
            </div>
            <ModalErrors errors={errors} tone="asked" />

            <div className="flex flex-wrap items-end gap-4 rounded-xl border border-ui-border bg-ui-surface p-4">
                <label className="min-w-0 flex-[1_1_12rem] text-sm font-semibold text-ui-text">
                    Name
                    <input autoFocus={!schedule} value={draft.name} onChange={(event) => draft.setName(event.target.value)} className={`mt-1 block w-full rounded border border-ui-border-strong bg-ui-canvas px-3 py-2 font-normal ${focusRing}`} />
                </label>
                <label className="text-sm font-semibold text-ui-text">
                    Queue starts at
                    <input type="datetime-local" value={draft.startsAt} onChange={(event) => draft.setStartsAt(event.target.value)} className={`mt-1 block rounded border border-ui-border-strong bg-ui-canvas px-3 py-2 font-normal ${focusRing}`} />
                </label>
                <div className="flex flex-col gap-1 text-sm font-semibold text-ui-text">
                    Default minutes
                    <span className="flex items-center gap-2">
                        <MinutesInput value={draft.defaultMinutes} label="Default minutes" onChange={draft.setDefaultMinutes} />
                        <button type="button" className={`${btnSecondary} font-normal`} disabled={draft.entries.length === 0} onClick={draft.applyDefaultMinutes}>
                            Apply to all matches
                        </button>
                    </span>
                </div>
                <p className="ml-auto text-right text-sm text-ui-text-mute">
                    {draft.entries.length} {draft.entries.length === 1 ? 'match' : 'matches'}
                    {endLabel && <span className="block text-base font-bold tabular-nums text-ui-text">{endLabel}</span>}
                </p>
            </div>

            <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(18rem,1fr)_minmax(0,2fr)]">
                <ScheduleMatchTree
                    divisions={divisions}
                    matches={matches}
                    reasonById={reasonById}
                    alternatePools={alternatePools}
                    draggedIds={dragged.map((match) => match.id)}
                    onAlternatePools={setAlternatePools}
                    onAdd={(added) => draft.place(added, null)}
                    onDragStart={beginDrag}
                    onDragEnd={endDrag}
                />
                <ScheduleQueueEditor
                    entries={draft.entries}
                    startMs={startMs}
                    routes={routes}
                    dragged={dragged}
                    canUndo={draft.canUndo}
                    onUndo={draft.undo}
                    onFixOrder={() => draft.sort(alternatePools)}
                    onDragStart={beginDrag}
                    onDragEnd={endDrag}
                    onPlace={draft.place}
                    onMove={draft.move}
                    onRemove={draft.remove}
                    onMinutes={draft.setMinutes}
                />
            </div>

            <ConfirmModal open={confirm === 'discard'} title="Discard changes" confirmText="Discard" onClose={() => setConfirm(null)} onConfirm={() => leave(schedule?.id)}>
                The changes to this schedule have not been saved.
            </ConfirmModal>
            <ConfirmModal
                open={confirm === 'delete'}
                title="Delete schedule"
                onClose={() => setConfirm(null)}
                onConfirm={async () => {
                    await remove();
                    leave();
                }}
            >
                Delete {schedule?.name}? Its matches are kept and can be scheduled again.
            </ConfirmModal>
        </div>
    );
}
