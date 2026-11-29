import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useTournamentPageContext } from "@/features/tournament/model/TournamentPageContext";
import { groupSchedulesByDay, selectDay } from "@/features/schedule/model/scheduleDays";
import { searchSchedule } from "@/features/schedule/model/scheduleDayView";
import { useNow } from "@/features/schedule/model/useNow";
import { useArchivedSchedules, useScheduleActivity, useSchedules } from "@/features/schedule/model/useSchedules";
import ScheduleMatchDetail from "@/features/schedule/ui/ScheduleMatchDetail";
import ScheduleOverview from "@/features/schedule/ui/ScheduleOverview";
import ScheduleSearchResults from "@/features/schedule/ui/ScheduleSearchResults";
import { btnSecondary, focusRing } from "@/styles/buttonStyles";

export default function SchedulePage() {
    const { tournamentId, divisions } = useTournamentPageContext();
    const schedules = useSchedules(tournamentId);
    const [params, setParams] = useSearchParams();
    const [showArchived, setShowArchived] = useState(false);
    const [search, setSearch] = useState("");
    const now = useNow();

    const activity = useScheduleActivity(tournamentId);
    const archived = useArchivedSchedules(tournamentId, showArchived);
    const archivedCount = activity.data?.archivedCount ?? 0;
    const visible = showArchived ? [...schedules.schedules, ...(archived.data ?? [])] : schedules.schedules;
    const days = groupSchedulesByDay(visible);
    const selectedDay = selectDay(days, params.get("day"));
    const isSearching = search.trim() !== "";
    const openedMatchId = Number(params.get("match")) || null;
    const openedSchedule = visible.find((schedule) => schedule.entries.some((entry) => entry.match.id === openedMatchId)) ?? null;

    function openMatch(matchId: number): void {
        setParams((current) => {
            const next = new URLSearchParams(current);
            next.set("match", String(matchId));
            return next;
        });
    }

    function openDay(dayKey: string): void {
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                next.set("day", dayKey);
                next.delete("match");
                return next;
            },
            { replace: true },
        );
    }

    function closeMatch(): void {
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                next.delete("match");
                return next;
            },
            { replace: true },
        );
    }

    if (schedules.query.isLoading) {
        return <p className="py-12 text-center text-sm text-ui-text-mute">Loading the schedule…</p>;
    }
    if (schedules.query.isError) {
        return <p className="py-12 text-center text-sm text-state-failed">Unable to load the schedule.</p>;
    }

    return (
        <div className="flex min-w-0 flex-col gap-3">
            {(selectedDay || archivedCount > 0) && (
                <div className="flex flex-wrap items-center gap-2">
                    {selectedDay && (
                        <input
                            type="search"
                            aria-label="Find a player, match, division, phase or schedule"
                            placeholder="Find a player, match or phase"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            className={`min-h-11 w-full rounded border border-ui-border-strong bg-ui-surface px-3 text-sm text-ui-text sm:max-w-sm ${focusRing}`}
                        />
                    )}
                    {archivedCount > 0 && (
                        <button type="button" className={`${btnSecondary} ml-auto`} onClick={() => setShowArchived((value) => !value)}>
                            {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
                        </button>
                    )}
                </div>
            )}

            {!selectedDay && <p className="rounded-xl border border-dashed border-ui-border-strong py-16 text-center text-sm text-ui-text-mute">No schedule has been created yet.</p>}
            {selectedDay && isSearching && (
                <ScheduleSearchResults results={searchSchedule(days, divisions, search, now)} selectedMatchId={openedMatchId} onOpenMatch={openMatch} />
            )}
            {selectedDay && !isSearching && (
                <ScheduleOverview
                    days={days}
                    selectedDay={selectedDay}
                    dayRequested={params.has("day")}
                    divisions={divisions}
                    now={now}
                    selectedMatchId={openedMatchId}
                    onSelectDay={openDay}
                    onOpenMatch={openMatch}
                />
            )}

            <ScheduleMatchDetail schedule={openedSchedule} matchId={openedMatchId} divisions={divisions} onClose={closeMatch} />
        </div>
    );
}
