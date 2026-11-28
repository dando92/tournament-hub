import assert from 'node:assert/strict';
import test from 'node:test';
import type { MatchSummaryDto } from '@tournament-hub/contracts';

import {
    arrangeMatches, buildMatchTree, commonDuration, entryStarts, insertionTarget, laterSource, moveEntry, placeInQueue, poolRoutes, queueEnd, sortQueue,
    type QueueEntry,
} from '../../src/features/control-room/model/scheduleQueue.ts';
import { dropLabel, matchTreeRows, queueEndLabel, queueRows, scheduleCandidates, scheduleDraftProblems } from '../../src/features/control-room/model/scheduleQueueView.ts';

const pool = (id: number, name: string) => ({ id, name, displayIdentifier: null });
const divisions = [
    {
        id: 1, name: 'Open',
        phases: [
            { id: 1, name: 'Qualifiers', phaseGroups: [pool(1, 'Pool A'), pool(2, 'Pool B')] },
            { id: 2, name: 'Bracket', phaseGroups: [pool(3, 'Pool')] },
        ],
    },
] as never;

function match(id: number, phaseGroupId: number, sources: Array<['match' | 'phase_group', number]> = []): MatchSummaryDto {
    return {
        id, phaseGroupId, name: `Match ${id}`, subtitle: '', entrants: [{ id, name: `Player ${id}`, type: 'player', player: null }],
        incomingRules: sources.map(([sourceKind, sourceId]) => ({ sourceKind, sourceId })),
    } as never;
}

function entry(value: MatchSummaryDto, expectedDurationMinutes = 20, locked = false): QueueEntry {
    return { match: value, expectedDurationMinutes, locked };
}

const ids = (entries: QueueEntry[]) => entries.map((item) => item.match.id);

test('names the pool in a route only when the phase shows its pools', () => {
    const routes = poolRoutes(divisions);

    assert.equal(routes.get(1), 'Open / Qualifiers / Pool A');
    assert.equal(routes.get(3), 'Open / Bracket');
});

test('arranges pools one after another or alternating, with sources first', () => {
    const matches = [match(30, 3, [['match', 31]]), match(31, 3, [['phase_group', 1], ['phase_group', 2]]), match(21, 2), match(20, 2), match(11, 1), match(10, 1)];

    assert.deepEqual(arrangeMatches(matches, divisions, false).map((item) => item.id), [10, 11, 20, 21, 31, 30]);
    assert.deepEqual(arrangeMatches(matches, divisions, true).map((item) => item.id), [10, 20, 11, 21, 31, 30]);
});

test('keeps every match when the rules form a cycle', () => {
    const matches = [match(10, 1, [['match', 11]]), match(11, 1, [['match', 10]])];

    assert.deepEqual(arrangeMatches(matches, divisions, false).map((item) => item.id), [10, 11]);
});

test('inserts new matches with the default duration and keeps the duration of moved ones', () => {
    const queue = [entry(match(10, 1)), entry(match(11, 1), 45)];
    const moved = placeInQueue(queue, [match(11, 1), match(20, 2)], 10, 15);

    assert.deepEqual(ids(moved), [11, 20, 10]);
    assert.deepEqual(moved.map((item) => item.expectedDurationMinutes), [45, 15, 20]);
    assert.deepEqual(ids(placeInQueue(queue, [match(10, 1)], null, 15)), [11, 10]);
});

test('never lands before a locked match nor on a match being moved', () => {
    const queue = [entry(match(10, 1), 20, true), entry(match(11, 1)), entry(match(20, 2))];

    assert.equal(insertionTarget(queue, [], 0), 11);
    assert.equal(insertionTarget(queue, [11], 0), 20);
    assert.equal(insertionTarget(queue, [], 3), null);
    assert.deepEqual(ids(moveEntry(queue, 1, -1)), [10, 11, 20]);
    assert.deepEqual(ids(moveEntry(queue, 1, 1)), [10, 20, 11]);
});

test('reports a source queued later and fixes the order around locked matches', () => {
    const queue = [entry(match(31, 3, [['phase_group', 1]])), entry(match(20, 2), 20, true), entry(match(10, 1))];

    assert.equal(laterSource(queue, 0)?.id, 10);
    assert.equal(laterSource(queue, 2), null);
    assert.deepEqual(ids(sortQueue(queue, divisions, false)), [20, 10, 31]);
});

test('derives starts, end and the common duration', () => {
    const queue = [entry(match(10, 1), 20), entry(match(11, 1), 45), entry(match(20, 2), 20)];

    assert.deepEqual(entryStarts(queue, 0), [0, 20 * 60_000, 65 * 60_000]);
    assert.equal(queueEnd(queue, 0), 85 * 60_000);
    assert.equal(commonDuration(queue), 20);
    assert.equal(commonDuration([]), 30);
});

test('builds the tree without implicit pools and searches players', () => {
    const matches = [match(10, 1), match(20, 2), match(31, 3)];
    const [open] = buildMatchTree(divisions, matches, '');

    assert.deepEqual(open.matches.map((item) => item.id), [10, 20, 31]);
    assert.equal(open.children[0].children[0].label, 'Pool A');
    assert.equal(open.children[1].children[0].isMatch, true);
    assert.deepEqual(buildMatchTree(divisions, matches, 'player 20')[0].matches.map((item) => item.id), [20]);
});

test('says why a match cannot be added, the draft winning over other schedules', () => {
    const completed = { ...match(10, 1), state: 'completed' } as MatchSummaryDto;
    const other = { id: 9, name: 'Stage', entries: [{ match: match(20, 2) }] } as never;
    const { matches, reasonById } = scheduleCandidates([completed, match(11, 1), match(31, 3)], [other], [entry(match(11, 1))]);

    assert.deepEqual(matches.map((item) => item.id), [10, 11, 31, 20]);
    assert.deepEqual([...reasonById], [[10, 'Completed'], [20, 'In Stage'], [11, 'Added']]);
});

test('refuses a draft without a name, a start or, when new, a match', () => {
    const blank = { name: ' ', startsAt: '', entries: [] };

    assert.equal(scheduleDraftProblems(blank, true).length, 3);
    assert.equal(scheduleDraftProblems(blank, false).length, 2);
    assert.deepEqual(scheduleDraftProblems({ name: 'Stage', startsAt: '2026-11-28T10:00', entries: [] }, false), []);
});

test('draws rows with their start, the match they wait for and the moves they allow', () => {
    const startMs = new Date(2026, 10, 28, 10, 0).getTime();
    const queue = [entry(match(20, 2), 20, true), entry(match(31, 3, [['phase_group', 1]]), 30), entry(match(10, 1))];
    const rows = queueRows(queue, startMs, poolRoutes(divisions));

    assert.match(rows[1].start, /10[:.]20/);
    assert.equal(rows[1].waitsFor, 'Open / Qualifiers / Pool A / Match 10');
    assert.deepEqual(rows.map((row) => [row.canMoveUp, row.canMoveDown]), [[false, true], [false, true], [true, false]]);
    assert.equal(queueRows(queue, null, new Map())[0].start, '–');
    assert.match(dropLabel(queue, [match(10, 1)], 31, startMs), /^Drop Match 10 here, starts at 10[:.]20/);
    assert.match(dropLabel(queue, [match(11, 1), match(21, 2)], null, startMs), /^Drop 2 matches here, starts at 11[:.]10/);
    assert.equal(queueEndLabel([], startMs), null);
    assert.match(queueEndLabel(queue, startMs) ?? '', /^ends 11[:.]10/);
});

test('opens the tree down to the pools and lists only what can be added', () => {
    const tree = buildMatchTree(divisions, [match(10, 1), match(20, 2)], '');
    const view = { toggled: new Set<string>(), searching: false, alternatePools: false };
    const rows = matchTreeRows(tree, divisions, new Map([[10, 'Added']]), view);

    assert.deepEqual(rows.map((row) => [row.node.label, row.free.length]), [['Open', 1], ['Qualifiers', 1], ['Pool A', 0], ['Pool B', 1]]);
    assert.equal(matchTreeRows(tree, divisions, new Map(), { ...view, searching: true }).length, 6);
    assert.equal(matchTreeRows(tree, divisions, new Map(), { ...view, toggled: new Set(['pool-1']) }).length, 5);
});
