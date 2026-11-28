import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { useTournamentPageContext } from "@/features/tournament/model/TournamentPageContext";
import { useArchivedSchedules, useSchedules } from "@/features/schedule/model/useSchedules";
import { summarizeSchedule } from "@/features/schedule/model/scheduleSummary";
import ScheduleSwitcher from "@/features/schedule/ui/ScheduleSwitcher";
import ControlRoomSchedulePanel from "@/features/control-room/ui/ControlRoomSchedulePanel";
import { btnCreate, btnSecondary } from "@/styles/buttonStyles";

export default function ControlRoomPage() {
    const { tournamentId, divisions, controls } = useTournamentPageContext();
    const room = useSchedules(tournamentId);
    const [showArchived, setShowArchived] = useState(false);
    const navigate = useNavigate();
    const [search, setSearch] = useSearchParams();
    const selectedScheduleId = Number(search.get("schedule")) || null;

    const archived = useArchivedSchedules(tournamentId, showArchived);
    const visible = useMemo(
        () => (showArchived ? [...room.schedules, ...(archived.data ?? [])] : room.schedules),
        [showArchived, room.schedules, archived.data],
    );
    const summaries = useMemo(() => visible.map((schedule) => summarizeSchedule(schedule)), [visible]);
    const selected = visible.find((schedule) => schedule.id === selectedScheduleId) ?? operationalFirst(visible) ?? null;

    if (!controls) {
        return <p className="text-sm text-ui-text-mute">Control Room is available to tournament staff.</p>;
    }

    return (
        <div className="flex min-w-0 flex-col gap-4">
            <div className="flex justify-end">
                <button type="button" className={btnSecondary} onClick={() => setShowArchived((value) => !value)}>
                    {showArchived ? "Hide archived" : "Show archived"}
                </button>
            </div>

            {room.query.isLoading ? (
                <p className="text-sm text-ui-text-mute">Loading Control Room…</p>
            ) : room.query.isError ? (
                <p className="text-sm text-state-failed">Unable to load the Control Room.</p>
            ) : (
                <>
                    <ScheduleSwitcher
                        summaries={summaries}
                        selectedId={selected?.id ?? null}
                        onSelect={(scheduleId) => setSearch({ schedule: String(scheduleId) }, { replace: true })}
                        trailing={
                            <Link to="new" className={`flex min-h-14 w-56 shrink-0 items-center justify-center rounded-xl border text-sm font-semibold ${btnCreate}`}>
                                + New schedule
                            </Link>
                        }
                    />

                    {selected && (
                        <ControlRoomSchedulePanel
                            key={selected.id}
                            schedule={selected}
                            tournamentId={tournamentId}
                            divisions={divisions}
                            busy={room.pending}
                            onManage={() => navigate(String(selected.id))}
                            onStart={() => room.start(selected.id)}
                            onStop={() => room.stop(selected.id)}
                            onArchive={() => room.archive(selected.id)}
                            onUnarchive={() => room.unarchive(selected.id)}
                            onStartFrom={(entryId) => room.startFrom(selected.id, entryId)}
                            onUpdateEntryTime={(entryId, minutes) => room.updateEntryTime(selected.id, entryId, minutes)}
                        />
                    )}
                </>
            )}
        </div>
    );
}

function operationalFirst<T extends { status: string }>(schedules: T[]): T | undefined {
    return schedules.find((schedule) => schedule.status === "running") ?? schedules[0];
}
