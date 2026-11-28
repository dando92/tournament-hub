import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronDown, faChevronUp, faGripVertical, faLock, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { MatchSummaryDto } from '@tournament-hub/contracts';

import { insertionTarget, type QueueEntry } from '@/features/control-room/model/scheduleQueue';
import { dropLabel, queueRows, type DropTarget } from '@/features/control-room/model/scheduleQueueView';
import MinutesInput from '@/features/control-room/ui/MinutesInput';
import { btnSecondary, focusRing } from '@/styles/buttonStyles';

type Props = {
    entries: QueueEntry[];
    startMs: number | null;
    routes: Map<number, string>;
    dragged: MatchSummaryDto[];
    canUndo: boolean;
    onUndo: () => void;
    onFixOrder: () => void;
    onDragStart: (event: DragEvent, matches: MatchSummaryDto[]) => void;
    onDragEnd: () => void;
    onPlace: (matches: MatchSummaryDto[], beforeId: number | null) => void;
    onMove: (index: number, step: 1 | -1) => void;
    onRemove: (matchId: number) => void;
    onMinutes: (matchId: number, minutes: number) => void;
};

export default function ScheduleQueueEditor({
    entries, startMs, routes, dragged, canUndo, onUndo, onFixOrder, onDragStart, onDragEnd, onPlace, onMove, onRemove, onMinutes,
}: Props) {
    const [target, setTarget] = useState<DropTarget>(undefined);
    const draggedIds = dragged.map((match) => match.id);
    const dragging = dragged.length > 0;
    const rows = queueRows(entries, startMs, routes);
    const label = dragging ? dropLabel(entries, dragged, target, startMs) : '';

    useEffect(() => {
        if (!dragging) {
            setTarget(undefined);
        }
    }, [dragging]);

    function hover(event: DragEvent, index: number) {
        if (!dragging || draggedIds.includes(entries[index].match.id)) {
            return;
        }
        const box = event.currentTarget.getBoundingClientRect();
        setTarget(insertionTarget(entries, draggedIds, event.clientY < box.top + box.height / 2 ? index : index + 1));
    }

    function drop(event: DragEvent) {
        event.preventDefault();
        if (dragging && target !== undefined) {
            onPlace(dragged, target);
        }
        onDragEnd();
    }

    return (
        <section
            onDragOver={(event) => dragging && event.preventDefault()}
            onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setTarget(undefined)}
            onDrop={drop}
            className={`min-w-0 overflow-hidden rounded-xl border bg-ui-surface ${dragging ? 'border-ui-accent' : 'border-ui-border'}`}
        >
            <div className="flex flex-wrap items-center gap-2 bg-ui-raised px-3 py-2">
                <h2 className="flex-1 font-bold text-ui-text">Match queue</h2>
                {rows.some((row) => row.waitsFor) && (
                    <button type="button" className={btnSecondary} onClick={onFixOrder}>
                        Fix order
                    </button>
                )}
                <button type="button" className={btnSecondary} disabled={!canUndo} onClick={onUndo}>
                    Undo
                </button>
            </div>

            <ol>
                {rows.map(({ entry, route, start, lineup, waitsFor, canMoveUp, canMoveDown }, index) => {
                    const { match, locked } = entry;
                    return (
                        <li key={match.id} className="border-t border-ui-separator bg-ui-row">
                            {dragging && target === match.id && (
                                <div className="mx-3 my-1.5 rounded-lg border-2 border-dashed border-ui-accent bg-ui-selected p-3 text-sm font-bold text-ui-text">{label}</div>
                            )}
                            <div
                                data-queue-row
                                onDragOver={(event) => hover(event, index)}
                                className={`flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 ${draggedIds.includes(match.id) ? 'opacity-40' : ''}`}
                            >
                                {locked ? (
                                    <span title="Played, cannot be moved" className="flex h-11 w-11 shrink-0 items-center justify-center text-ui-text-mute">
                                        <FontAwesomeIcon icon={faLock} />
                                        <span className="sr-only">Played, cannot be moved</span>
                                    </span>
                                ) : (
                                    <span
                                        draggable
                                        title="Drag to reorder"
                                        onDragStart={(event) => {
                                            const row = event.currentTarget.closest('[data-queue-row]');
                                            if (row) {
                                                event.dataTransfer.setDragImage(row, 24, 32);
                                            }
                                            onDragStart(event, [match]);
                                        }}
                                        onDragEnd={onDragEnd}
                                        className="flex h-11 w-11 shrink-0 cursor-grab items-center justify-center rounded text-ui-text-mute transition-colors hover:bg-ui-raised hover:text-ui-text active:cursor-grabbing"
                                    >
                                        <FontAwesomeIcon icon={faGripVertical} />
                                    </span>
                                )}
                                <span className="w-16 shrink-0 text-sm font-bold tabular-nums text-ui-text">{start}</span>
                                <span className="min-w-0 flex-[1_1_12rem]">
                                    <span className="block text-xs text-ui-text-mute">{route}</span>
                                    <span className="text-sm font-semibold text-ui-text">{match.name}</span>{' '}
                                    <span className="text-xs text-ui-text-mute">{lineup}</span>
                                    {waitsFor && (
                                        <span className="block text-xs text-ui-text-soft">
                                            <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-state-pending" />
                                            Waits for {waitsFor}, which is later in the queue
                                        </span>
                                    )}
                                </span>
                                {locked ? (
                                    <span className="text-sm text-ui-text-mute">{entry.expectedDurationMinutes} min</span>
                                ) : (
                                    <>
                                        <span className="flex items-center gap-1.5 text-sm text-ui-text-mute">
                                            <MinutesInput value={entry.expectedDurationMinutes} label={`Minutes for ${route} / ${match.name}`} onChange={(minutes) => onMinutes(match.id, minutes)} />
                                            min
                                        </span>
                                        <span className="flex">
                                            <RowButton label={`Move ${match.name} up`} disabled={!canMoveUp} onClick={() => onMove(index, -1)}>
                                                <FontAwesomeIcon icon={faChevronUp} />
                                            </RowButton>
                                            <RowButton label={`Move ${match.name} down`} disabled={!canMoveDown} onClick={() => onMove(index, 1)}>
                                                <FontAwesomeIcon icon={faChevronDown} />
                                            </RowButton>
                                            <RowButton label={`Remove ${match.name}`} onClick={() => onRemove(match.id)}>
                                                <FontAwesomeIcon icon={faXmark} />
                                            </RowButton>
                                        </span>
                                    </>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ol>

            <div
                onDragOver={() => dragging && setTarget(null)}
                className={`m-3 rounded-lg border-2 border-dashed p-5 text-center text-sm ${dragging ? 'border-ui-accent text-ui-text' : 'border-ui-border-strong text-ui-text-mute'} ${
                    dragging && target === null ? 'bg-ui-selected font-bold' : ''
                }`}
            >
                {!dragging ? 'Drag a match, pool, phase or division here' : target === null ? label : 'Drop at the end of the queue'}
            </div>
        </section>
    );
}

function RowButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={`flex h-11 w-9 items-center justify-center rounded text-ui-text-mute hover:text-ui-text disabled:opacity-30 ${focusRing}`}
        >
            {children}
        </button>
    );
}
