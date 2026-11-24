import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass, faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
import { useDivisionMatchesPage } from "@/features/division/model/useDivisionMatchesPage";
import PoolAdvancementEditor from "@/features/division/ui/PoolAdvancementEditor";
import ConnectedMatchCard from "@/features/match/ui/ConnectedMatchCard";
import MatchListRow from "@/features/match/ui/MatchListRow";
import { rowOfMatch } from "@/features/match/model/matchRow";
import CreateMatchModal from "@/features/match/ui/CreateMatchModal";
import PoolStandingsTable from "@/features/match/ui/PoolStandingsTable";
import PoolTiebreakButton from "@/features/match/ui/PoolTiebreakButton";
import StatusIcon, { StatusBadge } from "@/shared/components/ui/StatusIcon";
import CreateCard from "@/shared/components/ui/CreateCard";
import { poolStatus } from "@/features/tournament/model/treeStatus";
import { btnPrimary } from "@/styles/buttonStyles";
import { useRef, useState } from 'react';
import type { Match } from '@/features/match/model/types';
import { getMatchProgress, type MatchProgress } from '@/features/match/model/matchStatus';
import type { Status } from '@/shared/components/ui/status';


const LIST_MAX_HEIGHT = "max-h-[min(48vh,26rem)]";

export default function DivisionMatchesPage() {
  const page = useDivisionMatchesPage();
  const { division, controls, tournamentId, groups, highlight, selectedMatch, matchCreation } = page;

  return (
    <div className="flex flex-col gap-3">
      {page.advancementEditorPool && (
        <PoolAdvancementEditor
          division={division}
          phaseGroup={page.advancementEditorPool}
          allMatches={page.matches}
          onClose={page.closeAdvancement}
        />
      )}
      <div className="relative flex flex-wrap items-center gap-2">
        <ScopeProgress matches={groups.flatMap((group) => group.matches)} />

        {page.selectedPhaseGroupId !== null && (
          <span className="inline-flex overflow-hidden rounded-lg border border-ui-border" role="group" aria-label="Pool view">
            {(["matches", "standings"] as const).map((view) => (
              <button
                key={view}
                type="button"
                aria-pressed={page.poolView === view}
                onClick={() => page.setPoolView(view)}
                className={`px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ${page.poolView === view ? "bg-ui-selected text-ui-text" : "text-ui-text-mute"}`}
              >
                {view === "matches" ? "Matches" : "Standings"}
              </button>
            ))}
          </span>
        )}

        {/* Its own line below sm, so the search grows across it; from sm up it dissolves into the single toolbar row. */}
        <div className="relative flex basis-full items-center gap-2 sm:static sm:contents">
          <CollapsibleSearch query={page.query} onChange={page.setQuery} resultCount={page.totalInScope} scopeName={division.name} />
          {controls && page.createTargetPool !== undefined && (
            <button type="button" onClick={matchCreation.openCreateMatch} className={`${btnPrimary} ml-auto text-sm`}>
              <FontAwesomeIcon icon={faPlus} className="mr-2 text-xs" />
              New match
            </button>
          )}
        </div>
      </div>

      {page.totalInScope === 0 ? (
        <EmptyState
          searching={page.searching}
          controls={controls}
          hasPhase={groups.length > 0}
          onCreate={matchCreation.openCreateMatch}
        />
      ) : (
        <div className={`flex flex-col overflow-hidden rounded-lg border border-ui-border bg-ui-row ${LIST_MAX_HEIGHT}`}>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {groups
              .filter((group) => group.matches.length > 0)
              .map((group) => (
                <section key={group.pool.id} className="border-t border-ui-separator first:border-t-0">
                  <header className="sticky top-0 z-10 flex items-center border-b border-ui-separator bg-ui-row text-[11px] font-semibold uppercase tracking-wider text-ui-text-mute">
                    <button
                      type="button"
                      aria-pressed={page.selectedPhaseGroupId === group.pool.id}
                      onClick={() => page.selectPhaseGroup(group.pool.id)}
                      className={`flex w-full items-center gap-2 border-l-[3px] px-3 py-1.5 text-left transition-colors hover:bg-ui-raised/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ui-accent ${
                        page.selectedPhaseGroupId === group.pool.id ? "border-ui-accent text-ui-text" : "border-transparent"
                      }`}
                    >
                      <StatusIcon status={poolStatus(group.pool)} className="h-3 w-3" />
                      {group.label}
                      {(groups.length > 1 || page.searching) && (
                        <span className="truncate font-medium normal-case tracking-normal">
                          {group.poolVisible ? `${division.name} / ${group.phaseName}` : division.name}
                        </span>
                      )}
                      <span className="ml-auto font-medium normal-case tracking-normal tabular-nums">
                        {group.matches.length}
                      </span>
                    </button>
                    {group.pool.state === "tiebreak_required" && (
                      <span className="mr-3 shrink-0 normal-case tracking-normal">
                        {controls ? (
                          <PoolTiebreakButton phaseGroupId={group.pool.id} tournamentId={tournamentId} divisionId={division.id} appearance="row" />
                        ) : (
                          <StatusBadge status="pending" label="Tiebreak required" />
                        )}
                      </span>
                    )}
                  </header>
                  {group.matches.map((match) => (
                    <div key={match.id} ref={match.id === highlight.matchId ? page.routedRowRef : undefined}>
                      <MatchListRow
                        match={rowOfMatch(match)}
                        selected={match.id === selectedMatch?.id}
                        routed={match.id === highlight.matchId}
                        controls={controls}
                        onSelect={() => page.selectMatch(match.id)}
                        onCommit={() => void page.commitMatch(match)}
                        onTiebreak={() => page.selectMatch(match.id)}
                      />
                    </div>
                  ))}
                </section>
              ))}
          </div>
        </div>
      )}

      {page.selectedPhaseGroupId !== null && page.poolView === "standings" ? (
        <PoolStandingsTable phaseGroupId={page.selectedPhaseGroupId} controls={controls} tournamentId={tournamentId} divisionId={division.id} />
      ) : (
      <div className="flex flex-col gap-3">
        {page.displayedMatches.map((match) => (
          <ConnectedMatchCard
            key={match.id}
            match={match}
            division={division}
            divisionEntrants={page.entrants}
            allMatches={page.matches}
            actions={page.actions}
            controls={controls}
            tournamentId={tournamentId}
            highlight={highlight}
            onHighlight={page.setHighlight}
          />
        ))}
      </div>
      )}

      <CreateMatchModal
        open={matchCreation.createMatchOpen}
        onClose={matchCreation.closeCreateMatch}
        onCreate={matchCreation.createMatch}
        divisionId={division.id}
        phaseId={page.createTargetPhase}
        phaseGroupId={page.scopePoolId ?? undefined}
        tournamentId={tournamentId}
      />
    </div>
  );
}

function CollapsibleSearch({ query, onChange, resultCount, scopeName }: { query: string; onChange: (query: string) => void; resultCount: number; scopeName: string }) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [focused, setFocused] = useState(false);
    const searching = query.trim().length > 0;
    const open = focused || searching;

    return (
        <>
            <span className="h-9 w-9 shrink-0 sm:-order-1" aria-hidden="true" />
            {/* Absolute so it can grow over the rest of the toolbar while the spacer above keeps its square. */}
            <label
                className={`absolute left-0 top-0 z-20 flex h-9 cursor-text items-center gap-2 overflow-hidden rounded border bg-ui-surface px-[11px] transition-[width,border-color] duration-200 ease-out ${
                    open ? 'w-full border-ui-accent ring-2 ring-ui-accent/20' : 'w-9 border-ui-border-strong hover:border-ui-text-mute'
                }`}
            >
                <FontAwesomeIcon icon={faMagnifyingGlass} className="shrink-0 text-xs text-ui-text-mute" />
                <input
                    ref={inputRef}
                    type="search"
                    value={query}
                    onChange={(event) => onChange(event.target.value)}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                            onChange('');
                            inputRef.current?.blur();
                        }
                    }}
                    placeholder={`Search all of ${scopeName}…`}
                    aria-label="Search matches"
                    className="w-full min-w-0 bg-transparent text-sm text-ui-text outline-none placeholder:text-ui-text-mute [&::-webkit-search-cancel-button]:hidden"
                />
                {searching && (
                    <span className="shrink-0 rounded-full bg-ui-selected px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ui-text-soft">
                        {resultCount} result{resultCount !== 1 ? 's' : ''}
                    </span>
                )}
                {searching && (
                    <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => onChange('')}
                        aria-label="Clear search"
                        className="shrink-0 rounded-full px-1.5 py-0.5 text-ui-text-mute transition-colors hover:bg-ui-border hover:text-ui-text"
                    >
                        <FontAwesomeIcon icon={faXmark} />
                    </button>
                )}
            </label>
        </>
    );
}

function ScopeProgress({ matches }: { matches: Match[] }) {
    if (matches.length === 0) {
        return null;
    }
    const progress = matches.map(getMatchProgress);
    const completed = progress.filter((value) => value === 'completed').length;
    return <StatusBadge status={scopeStatus(progress, completed === matches.length)} label={`${completed}/${matches.length} completed`} />;
}

function scopeStatus(progress: MatchProgress[], allCompleted: boolean): Status {
    if (allCompleted) {
        return 'done';
    }
    if (progress.some((value) => value === 'tiebreakRequired' || value === 'tiebreakInProgress' || value === 'readyToCommit')) {
        return 'pending';
    }
    return progress.some((value) => value !== 'empty') ? 'running' : 'idle';
}

function EmptyState({
  searching,
  controls,
  hasPhase,
  onCreate,
}: {
  searching: boolean;
  controls: boolean;
  hasPhase: boolean;
  onCreate: () => void;
}) {
  if (searching) {
    return <p className="py-10 text-center text-sm text-ui-text-mute">No match found.</p>;
  }
  if (!hasPhase) {
    return (
      <p className="py-10 text-center text-sm text-ui-text-mute">
        {controls ? "No phase here yet. Right-click a division in the tree to add one." : "No phase here yet."}
      </p>
    );
  }
  if (!controls) {
    return <p className="py-10 text-center text-sm text-ui-text-mute">No matches yet.</p>;
  }
  return <CreateCard label="Create match" onClick={onCreate} />;
}
