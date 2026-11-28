import test from "node:test";
import assert from "node:assert/strict";

import { getCommitBlocker, getMatchCommitState, getMatchProgress, getMatchProgressLabel, getScopeProgress, hasAllStandings } from "../../src/features/match/model/matchStatus.ts";
import type { Match } from "../../src/features/match/model/types.ts";

const TIE = { playerIds: [101, 102], fromPlacement: 1, toPlacement: 2 };

function match(status: Match["resultState"]["status"], tiebreaks: Match["tiebreaks"] = []): Match {
  return {
    id: 1,
    name: "Match",
    subtitle: "",
    notes: "",
    scoringSystem: "PlacementPointsWithFailZero",
    active: false,
    entrants: [],
    rounds: [{ id: 1, counted: true, song: null, standings: [] }],
    tiebreaks,
    advancementRules: [],
    resultState: { status, entries: [], ambiguousTies: status === "tiebreak_required" ? [TIE] : [] },
    matchResult: null,
    phaseGroupId: 1,
  };
}

function handScoredAttempt(points: Array<number | null>): Match["tiebreaks"] {
  return [{
    id: 50,
    sequence: 1,
    invalidated: false,
    kind: "manual",
    algorithm: null,
    song: null,
    standings: TIE.playerIds.map((playerId, index) => ({
      id: 500 + index,
      player: { id: playerId, playerName: `Player ${playerId}` },
      score: null,
      value: points[index],
    })),
  }];
}

test("shows the tiebreak action instead of commit for an ambiguous placement", () => {
  const tied = match("tiebreak_required");

  assert.equal(getMatchProgress(tied), "tiebreakRequired");
  assert.equal(getMatchProgressLabel("tiebreakRequired"), "Tiebreak required");
  assert.equal(getMatchCommitState(tied), "Tiebreak");
});

test("stops offering a tiebreak once one is on the table", () => {
  const attempted = match("tiebreak_required", handScoredAttempt([0, 0]));

  assert.equal(getMatchProgress(attempted), "tiebreakInProgress");
  assert.equal(getMatchProgressLabel("tiebreakInProgress"), "Tiebreak in progress");
  assert.equal(getMatchCommitState(attempted), "Tiebreak");
});

test("keeps the attempt in progress while its values separate nobody", () => {
  assert.equal(getMatchProgress(match("tiebreak_required", handScoredAttempt([1, 1]))), "tiebreakInProgress");
});

test("offers a tiebreak again once the attempt on the table was invalidated", () => {
  const attempts = handScoredAttempt([1, 0]);
  attempts[0].invalidated = true;

  assert.equal(getMatchProgress(match("tiebreak_required", attempts)), "tiebreakRequired");
});

test("uses the server result state as the commit authority", () => {
  assert.equal(getMatchCommitState(match("ready")), "Pending");
  assert.equal(getMatchCommitState(match("incomplete")), "Disabled");
});

test("does not wait for the scores of a warm-up", () => {
  const player = { id: 101, playerName: "Player 101" };
  const played = {
    ...match("ready"),
    entrants: [{ id: 1, name: "Player 101", type: "player", status: "active", participants: [{ id: 1, roles: ["competitor"], status: "registered", player }] }],
    rounds: [
      { id: 1, counted: false, song: { id: 9, title: "Warm-up" }, standings: [] },
      { id: 2, counted: true, song: { id: 10, title: "Counted" }, standings: [{ id: 1, points: 1, player, score: { id: 1, percentage: 90, isFailed: false } }] },
    ],
  } as unknown as Match;

  assert.equal(hasAllStandings(played), true);
  assert.equal(getCommitBlocker({ ...played, resultState: { status: "incomplete", entries: [], ambiguousTies: [] } }), "0 scores missing");
});

test("sums up a scope by what is stuck before what is moving", () => {
  const done = { ...match("ready"), matchResult: { id: 1, playerPoints: [] } };

  assert.deepEqual(getScopeProgress([done, match("ready")]), { status: "pending", completed: 1, total: 2 });
  assert.equal(getScopeProgress([done]).status, "done");
  assert.equal(getScopeProgress([done, { ...match("incomplete"), rounds: [] }]).status, "running");
  assert.equal(getScopeProgress([{ ...match("incomplete"), rounds: [] }]).status, "idle");
});
