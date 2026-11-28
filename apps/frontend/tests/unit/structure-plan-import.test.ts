import assert from 'node:assert/strict';
import test from 'node:test';

import { firstImportedDivision, importProblems, parseStructurePlan, planDivisionSummaries } from '../../src/features/tournament/model/structurePlanImport.ts';

const nodes = [
    { localId: 'd', kind: 'division', name: 'Main' },
    { localId: 'p', kind: 'phase', parentLocalId: 'd' },
    { localId: 'g', kind: 'phaseGroup', parentLocalId: 'p' },
    { localId: 'm', kind: 'match', parentLocalId: 'g' },
    { localId: 'e', kind: 'entrant', parentLocalId: 'd' },
    { localId: 'd2', kind: 'division', name: 'Empty' },
];

test('refuses a file that is not a structure plan', () => {
    assert.throws(() => parseStructurePlan('{'), /not valid JSON/);
    assert.throws(() => parseStructurePlan('null'), /no nodes and routes/);
    assert.throws(() => parseStructurePlan('{"nodes":[]}'), /no nodes and routes/);
});

test('completes a plan with what a file may leave out', () => {
    const plan = parseStructurePlan('{"nodes":[],"routes":[]}');

    assert.deepEqual(plan.source, { kind: 'manual' });
    assert.deepEqual(plan.basedOn, []);
});

test('counts the players and matches of each division', () => {
    const plan = parseStructurePlan(JSON.stringify({ nodes, routes: [] }));

    assert.deepEqual(planDivisionSummaries(plan), [
        { localId: 'd', name: 'Main', playerCount: 1, matchCount: 1 },
        { localId: 'd2', name: 'Empty', playerCount: 0, matchCount: 0 },
    ]);
    assert.equal(firstImportedDivision(plan, { tournamentId: 1, rowIdByLocalId: { d: 8 } } as never), 8);
    assert.equal(importProblems(undefined, plan).length, 1);
    assert.equal(importProblems(1, null).length, 1);
    assert.deepEqual(importProblems(1, plan), []);
});
