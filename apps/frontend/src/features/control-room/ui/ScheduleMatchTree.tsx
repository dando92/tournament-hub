import { useMemo, useState, type DragEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronDown, faChevronRight, faGripVertical } from '@fortawesome/free-solid-svg-icons';
import type { MatchSummaryDto } from '@tournament-hub/contracts';

import { buildMatchTree } from '@/features/control-room/model/scheduleQueue';
import { matchTreeRows } from '@/features/control-room/model/scheduleQueueView';
import type { TournamentDivisionOption } from '@/features/tournament/model/types';
import { focusRing } from '@/styles/buttonStyles';

type Props = {
    divisions: TournamentDivisionOption[];
    matches: MatchSummaryDto[];
    reasonById: Map<number, string>;
    alternatePools: boolean;
    draggedIds: number[];
    onAlternatePools: (value: boolean) => void;
    onAdd: (matches: MatchSummaryDto[]) => void;
    onDragStart: (event: DragEvent, matches: MatchSummaryDto[]) => void;
    onDragEnd: () => void;
};

export default function ScheduleMatchTree({
    divisions, matches, reasonById, alternatePools, draggedIds, onAlternatePools, onAdd, onDragStart, onDragEnd,
}: Props) {
    const [search, setSearch] = useState('');
    const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
    const tree = useMemo(() => buildMatchTree(divisions, matches, search), [divisions, matches, search]);
    const rows = matchTreeRows(tree, divisions, reasonById, { toggled, searching: search.trim().length > 0, alternatePools });

    function toggle(key: string) {
        setToggled((current) => {
            const next = new Set(current);
            if (!next.delete(key)) {
                next.add(key);
            }
            return next;
        });
    }

    return (
        <section className="min-w-0 overflow-hidden rounded-xl border border-ui-border bg-ui-surface lg:sticky lg:top-0">
            <div className="flex flex-col gap-2 bg-ui-raised p-3">
                <h2 className="font-bold text-ui-text">Add matches</h2>
                <input
                    type="search"
                    aria-label="Find a division, phase, pool, match or player"
                    placeholder="Find a division, pool, match or player"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    className={`w-full rounded border border-ui-border-strong bg-ui-canvas px-3 py-2 text-sm text-ui-text ${focusRing}`}
                />
                <label className="flex items-center gap-2 text-sm text-ui-text-soft">
                    <input type="checkbox" checked={alternatePools} onChange={(event) => onAlternatePools(event.target.checked)} />
                    Alternate parallel pools
                </label>
            </div>
            <div className="max-h-[60vh] overflow-y-auto">
                {rows.map(({ node, open, free, note }) => {
                    const addable = free.length > 0;
                    const carried = addable && free.every((match) => draggedIds.includes(match.id));
                    return (
                        <div
                            key={node.key}
                            draggable={addable}
                            onDragStart={(event) => onDragStart(event, free)}
                            onDragEnd={onDragEnd}
                            style={{ paddingLeft: 12 + node.level * 18 }}
                            className={`flex min-h-11 items-center gap-2 border-t border-ui-separator bg-ui-row pr-2 text-sm text-ui-text ${
                                addable ? 'cursor-grab hover:bg-ui-raised active:cursor-grabbing' : ''
                            } ${carried ? 'opacity-40' : ''} ${node.isMatch ? '' : 'font-semibold'}`}
                        >
                            <FontAwesomeIcon icon={faGripVertical} className={`shrink-0 text-ui-text-mute ${addable ? '' : 'invisible'}`} />
                            {node.isMatch ? (
                                <span className="min-w-0 flex-1 truncate">{node.label}</span>
                            ) : (
                                <button
                                    type="button"
                                    aria-expanded={open}
                                    onClick={() => toggle(node.key)}
                                    className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded text-left ${focusRing}`}
                                >
                                    <FontAwesomeIcon icon={open ? faChevronDown : faChevronRight} className="w-3 shrink-0 text-xs text-ui-text-mute" />
                                    <span className="min-w-0 truncate">{node.label}</span>
                                </button>
                            )}
                            {addable ? (
                                <button
                                    type="button"
                                    aria-label={`Add ${node.label}`}
                                    onClick={() => onAdd(free)}
                                    className={`min-h-11 shrink-0 rounded px-2 font-semibold text-ui-text-soft hover:text-ui-text ${focusRing}`}
                                >
                                    {node.isMatch ? 'Add' : `Add ${free.length}`}
                                </button>
                            ) : (
                                <span className="max-w-[45%] shrink-0 truncate text-xs font-normal text-ui-text-mute">
                                    {note}
                                </span>
                            )}
                        </div>
                    );
                })}
                {rows.length === 0 && <p className="p-4 text-sm text-ui-text-mute">No matches found.</p>}
            </div>
        </section>
    );
}
