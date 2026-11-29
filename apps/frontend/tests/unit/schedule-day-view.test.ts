import test from "node:test";
import assert from "node:assert/strict";
import type { MatchSummaryDto, ScheduleDto } from "@tournament-hub/contracts";

import { previewLineup, sourceLabel } from "../../src/features/schedule/model/matchLineup.ts";
import { blocksByStart, blocksOpenAtFirst, matchCaption, scheduleBlocks, scheduleMatches, scheduleNow, searchSchedule } from "../../src/features/schedule/model/scheduleDayView.ts";
import { groupSchedulesByDay } from "../../src/features/schedule/model/scheduleDays.ts";
import type { TournamentDivisionOption } from "../../src/features/tournament/model/types.ts";

const NOW = new Date("2026-08-25T10:50:00.000Z");

const DIVISIONS = [
    {
        id: 1,
        name: "Open",
        phases: [
            { id: 1, name: "Round 1", matchCount: 2, phaseGroups: [{ id: 7, name: "Pool A" }, { id: 8, name: "Pool B" }] },
            { id: 2, name: "Finals", matchCount: 1, phaseGroups: [{ id: 9, name: "Finals" }] },
        ],
    },
] as TournamentDivisionOption[];

function match(overrides: Partial<MatchSummaryDto> = {}): MatchSummaryDto {
    return {
        id: 101,
        name: "Winners R1",
        subtitle: "",
        active: false,
        state: "open",
        phaseGroupId: 7,
        entrants: [],
        incomingRules: [],
        songCount: 0,
        handScored: false,
        missingScoreCount: 0,
        tiebreakInProgress: false,
        winner: null,
        ...overrides,
    } as MatchSummaryDto;
}

function schedule(overrides: Partial<ScheduleDto> = {}): ScheduleDto {
    return {
        id: 1,
        name: "Cabinet A",
        willStartAt: "2026-08-25T10:00:00.000Z",
        status: "running",
        currentEntryId: 12,
        staleCode: null,
        staleDetails: null,
        interruptionCode: null,
        interruptionDetails: null,
        interruptedAt: null,
        archivedAt: null,
        version: 1,
        entries: [
            {
                id: 11,
                position: 0,
                expectedDurationMinutes: 30,
                startedAt: "2026-08-25T10:00:00.000Z",
                completedAt: "2026-08-25T10:25:00.000Z",
                match: match({ id: 101, state: "completed", winner: { id: 5, playerName: "ALESSIO" } }),
            },
            {
                id: 12,
                position: 1,
                expectedDurationMinutes: 20,
                startedAt: "2026-08-25T10:25:00.000Z",
                completedAt: null,
                match: match({ id: 102, name: "Winners R2", active: true }),
            },
            { id: 13, position: 2, expectedDurationMinutes: 40, startedAt: null, completedAt: null, match: match({ id: 103, name: "Losers R2" }) },
        ],
        ...overrides,
    };
}

function matchesOf(input = schedule()) {
    return scheduleMatches(input, DIVISIONS, NOW);
}

function queue(groups: number[], overrides: Partial<ScheduleDto> = {}): ScheduleDto {
    return schedule({
        status: "inactive",
        currentEntryId: null,
        entries: groups.map((phaseGroupId, position) => ({
            id: 100 + position,
            position,
            expectedDurationMinutes: 10,
            startedAt: null,
            completedAt: null,
            match: match({ id: 200 + position, phaseGroupId }),
        })),
        ...overrides,
    });
}

test("the entry being played lasts until the present once it passes its expected end", () => {
    const [played, playing] = matchesOf();

    assert.equal(played.state, "completed");
    assert.equal(played.endMs - played.startMs, 25 * 60_000);
    assert.equal(playing.state, "playing");
    assert.equal(playing.endMs, NOW.getTime());
});

test("a schedule waiting on somebody says so on its current entry alone", () => {
    const states = (staleCode: ScheduleDto["staleCode"]) => matchesOf(schedule({ staleCode })).map(({ state }) => state);

    assert.deepEqual(states("UNRESOLVED_ENTRANTS"), ["completed", "waiting", "upcoming"]);
    assert.deepEqual(states("UNFILLABLE_ENTRANT_SLOTS"), ["completed", "blocked", "upcoming"]);
});

test("consecutive matches of a phase are one block, even when its pools alternate", () => {
    const blocks = scheduleBlocks(matchesOf(queue([7, 8, 7, 9, 7])));

    assert.deepEqual(blocks.map((block) => [block.title, block.matches.length, block.showsPool]), [
        ["Open · Round 1", 3, true],
        ["Open · Finals", 1, false],
        ["Open · Round 1", 1, false],
    ]);
});

test("a block reports the match being played, then how far it got", () => {
    assert.equal(scheduleBlocks(matchesOf())[0].state, "playing");
    assert.equal(scheduleBlocks(matchesOf())[0].completedCount, 1);
    assert.equal(scheduleBlocks(matchesOf(schedule({ status: "inactive", currentEntryId: null })))[0].state, "started");
    assert.equal(scheduleBlocks(matchesOf(queue([7])))[0].state, "upcoming");
});

test("the block holding the current match opens, or the first one not played", () => {
    const current = queue([7, 9, 7], { status: "running", currentEntryId: 101, staleCode: "NO_ROUNDS" });

    assert.deepEqual([...blocksOpenAtFirst(scheduleBlocks(matchesOf(current)))], ["1:101"]);
    assert.deepEqual([...blocksOpenAtFirst(scheduleBlocks(matchesOf(queue([7, 9]))))], ["1:100"]);
});

test("a finished block stays closed", () => {
    const done = schedule({ status: "completed", currentEntryId: null, entries: [schedule().entries[0]] });

    assert.equal(blocksOpenAtFirst(scheduleBlocks(matchesOf(done))).size, 0);
});

test("blocks of several schedules read in the order they start", () => {
    const late = scheduleBlocks(matchesOf(queue([7], { id: 1, willStartAt: "2026-08-25T14:00:00.000Z" })));
    const early = scheduleBlocks(matchesOf(queue([7], { id: 2, willStartAt: "2026-08-25T12:00:00.000Z" })));

    assert.deepEqual(blocksByStart([...late, ...early]).map((block) => block.schedule.id), [2, 1]);
});

test("a running schedule names its current match and the one after it", () => {
    const now = scheduleNow(schedule(), matchesOf());

    assert.equal(now.current?.entry.match.name, "Winners R2");
    assert.equal(now.next?.entry.match.name, "Losers R2");
});

test("a schedule that is not running plays nothing, whatever cursor it kept", () => {
    const stopped = schedule({ status: "inactive" });
    const now = scheduleNow(stopped, matchesOf(stopped));

    assert.equal(now.current, null);
    assert.equal(now.next?.entry.match.name, "Winners R2");
});

test("a search reaches every day, by player, phase or schedule", () => {
    const player = { id: 1, name: "MARTA", type: "player" as const, player: { id: 6, playerName: "MARTA" } };
    const nextDay = queue([9], { id: 2, name: "Cabinet B", willStartAt: "2026-08-26T10:00:00.000Z" });
    nextDay.entries[0].match = match({ id: 300, phaseGroupId: 9, entrants: [player] as MatchSummaryDto["entrants"] });
    const days = groupSchedulesByDay([schedule(), nextDay]);
    const found = (text: string) => searchSchedule(days, DIVISIONS, text, NOW).flatMap(({ matches }) => matches.map(({ entry }) => entry.match.id));

    assert.deepEqual(found(" marta "), [300]);
    assert.deepEqual(found("finals"), [300]);
    assert.deepEqual(found("cabinet a"), [101, 102, 103]);
    assert.deepEqual(found("nobody"), []);
    assert.deepEqual(found("  "), []);
});

test("a settled match is captioned by its winner, an empty one says nobody is in it", () => {
    const [played, , upcoming] = matchesOf();

    assert.equal(matchCaption(played), "Won by ALESSIO");
    assert.equal(matchCaption(upcoming), "No players yet");
});

test("a finished match collapses to its winner and an open one lists who is in it", () => {
    const played = match({
        entrants: [
            { id: 1, name: "ALESSIO", type: "player", player: { id: 5, playerName: "ALESSIO" } },
            { id: 2, name: "MARTA", type: "player", player: { id: 6, playerName: "MARTA" } },
        ],
        state: "completed",
        winner: { id: 5, playerName: "ALESSIO" },
    });

    assert.equal(previewLineup(played).winnerName, "ALESSIO");
    assert.deepEqual(previewLineup(played).playerNames, ["ALESSIO", "MARTA"]);
});

test("the slots a match is still waiting for are named by the rule that feeds them", () => {
    const pending = match({
        id: 300,
        entrants: [
            { id: 1, name: "ALESSIO", type: "player", player: { id: 5, playerName: "ALESSIO" } },
        ],
        incomingRules: [
            { id: 1, sourceKind: "match", sourceId: 101, sourceName: "Winners R1", sourcePlacement: 1, targetKind: "match", targetId: 300, targetName: "Grand final", targetSlot: 1 },
            { id: 2, sourceKind: "phase_group", sourceId: 9, sourceName: "Pool C", sourcePlacement: 2, targetKind: "match", targetId: 300, targetName: "Grand final", targetSlot: 2 },
        ],
    });

    assert.deepEqual(previewLineup(pending).pendingSources, ["2nd from Pool C"]);
});

test("a rule whose source no longer exists is still named, by what it points at", () => {
    const orphan = { id: 3, sourceKind: "match" as const, sourceId: 42, sourceName: null, sourcePlacement: 1, targetKind: "match" as const, targetId: 300, targetName: null, targetSlot: 1 };

    assert.equal(sourceLabel(orphan), "1st from Match 42");
});
