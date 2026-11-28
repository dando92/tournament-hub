import assert from 'node:assert/strict';
import test from 'node:test';

import { poolStandingsView } from '../../src/features/match/model/poolStandingsView.ts';
import { contendersOf, previewAutomaticOrder, tiebreakProblems, tiebreakRequest, tiedContenders } from '../../src/features/match/model/tiebreakProposal.ts';

const TIE = { playerIds: [1, 2], fromPlacement: 1, toPlacement: 2 };
const standing = (playerId: number, percentage: number, isFailed = false) => ({ player: { id: playerId }, score: { percentage, isFailed } });
const entrant = (id: number, seedNum: number | null) => ({ seedNum, participants: [{ player: { id, playerName: `P${id}` } }] });

const owner = {
    kind: 'match',
    match: {
        entrants: [entrant(1, 4), entrant(2, 3)],
        rounds: [
            { counted: true, standings: [standing(1, 90), standing(2, 80)] },
            { counted: true, standings: [standing(1, 10, true), standing(2, 90)] },
            { counted: false, standings: [standing(2, 1)] },
        ],
    },
} as never;

test('averages the counted rounds a player did not fail', () => {
    const contenders = contendersOf(owner);

    assert.equal(contenders.get(1)?.average, 90);
    assert.equal(contenders.get(2)?.average, 85);
});

test('previews the order each algorithm settles, a missing value last', () => {
    const tied = tiedContenders(TIE, contendersOf(owner));
    const orderOf = (algorithm: 'DivisionSeed' | 'MatchAveragePercentage', who = tied) => previewAutomaticOrder(who, algorithm).order.map((entry) => entry.contender.playerId);

    assert.deepEqual(orderOf('MatchAveragePercentage'), [1, 2]);
    assert.deepEqual(orderOf('DivisionSeed'), [2, 1]);
    assert.deepEqual(orderOf('DivisionSeed', [{ ...tied[1], seed: null }, tied[0]]), [1, 2]);
    assert.equal(previewAutomaticOrder(tied, 'DivisionSeed').stillTied, false);
    assert.equal(previewAutomaticOrder(tied.map((contender) => ({ ...contender, seed: 1 })), 'DivisionSeed').stillTied, true);
});

test('asks for what the chosen method needs and sends only that', () => {
    const choice = { mode: 'roll' as const, algorithm: 'DivisionSeed' as const, songId: 7, drawnSongIds: [] };

    assert.equal(tiebreakProblems(null, { ...choice, mode: 'manual' }).length, 1);
    assert.equal(tiebreakProblems(TIE, choice).length, 1);
    assert.equal(tiebreakProblems(TIE, { ...choice, drawnSongIds: [1, 2] }).length, 1);
    assert.equal(tiebreakProblems(TIE, { ...choice, mode: 'song', songId: null }).length, 1);
    assert.deepEqual(tiebreakRequest({ ...choice, drawnSongIds: [9] }), { songId: 9 });
    assert.deepEqual(tiebreakRequest({ ...choice, mode: 'automatic' }), { algorithm: 'DivisionSeed' });
    assert.deepEqual(tiebreakRequest({ ...choice, mode: 'manual' }), {});
});

test('offers reopening a pool only when a tiebreak decided it', () => {
    const standings = (status: string, invalidated: boolean) =>
        ({ status, ambiguousTies: [], tiebreaks: [{ invalidated }], advancementRules: [{ sourcePlacement: 1, targetName: 'Final', targetKind: 'match', targetSlot: 2 }] }) as never;

    assert.equal(poolStandingsView(standings('completed', false), true).canReopen, true);
    assert.equal(poolStandingsView(standings('completed', true), true).canReopen, false);
    assert.equal(poolStandingsView(standings('completed', false), false).canReopen, false);
    assert.equal(poolStandingsView(standings('completed', false), true).editable, false);
    assert.equal(poolStandingsView(standings('ready', false), true).destinationOf(1), 'Final · slot 2');
    assert.equal(poolStandingsView(standings('ready', false), true).destinationOf(2), null);
});
