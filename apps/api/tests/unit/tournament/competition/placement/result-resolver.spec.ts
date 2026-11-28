import { isPoolDecided, matchPoints, poolPoints, resolveResult } from '@tournament/competition/placement/result-resolver';

const standing = (id: number, points: number, percentage?: string, isFailed = false) => ({ player: { id }, points, score: percentage === undefined ? null : { percentage, isFailed } });
const PLAYERS = [{ playerId: 1, seed: 2 }, { playerId: 2, seed: 1 }];

describe('matchPoints', () => {
    it('has none until every counted round is settled', () => {
        expect(matchPoints([], PLAYERS)).toBeNull();
        expect(matchPoints([{ counted: false, song: {}, standings: [standing(1, 1), standing(2, 1)] }], PLAYERS)).toBeNull();
        expect(matchPoints([{ counted: true, song: {}, standings: [standing(1, 1)] }], PLAYERS)).toBeNull();
        expect(matchPoints([{ counted: true, song: null, standings: [standing(1, 0)] }], PLAYERS)).toBeNull();
    });

    it('sums the counted rounds and averages what was not failed', () => {
        const rounds = [
            { counted: true, song: {}, standings: [standing(1, 2, '90.00'), standing(2, 1, '80.00')] },
            { song: {}, standings: [standing(1, 1, '10.00', true), standing(2, 2, '90.00')] },
            { counted: false, song: {}, standings: [standing(1, 9, '1.00')] },
        ];

        expect(matchPoints(rounds, PLAYERS)).toEqual([
            { playerId: 1, points: 3, averagePercentage: 90, seed: 2 },
            { playerId: 2, points: 3, averagePercentage: 85, seed: 1 },
        ]);
    });
});

describe('pool results', () => {
    const matches = [
        { committed: true, playerIds: [1, 2], playerPoints: [{ playerId: 1, points: 2 }, { playerId: 2, points: 1 }] },
        { committed: true, playerIds: [2, 3], playerPoints: [{ playerId: 2, points: 1 }] },
    ];

    it('is decided once every match is committed', () => {
        expect(isPoolDecided([])).toBe(false);
        expect(isPoolDecided([...matches, { committed: false }])).toBe(false);
        expect(isPoolDecided(matches)).toBe(true);
    });

    it('adds up what each match committed', () => {
        expect(poolPoints(matches, () => null).map(({ playerId, points }) => [playerId, points])).toEqual([[1, 2], [2, 2], [3, 0]]);
    });

    it('reads an attempt the same from an entity and from a projected row', () => {
        const rules = [{ sourceKind: 'phase_group' as const, sourceId: 1, sourcePlacement: 1, targetKind: 'match' as const, targetId: 9, targetSlot: 1 }];
        const attempt = (value: (points: number) => number | string) => ({
            id: 1, sequence: 1, invalidated: false, kind: 'manual' as const,
            standings: [{ player: { id: 1 }, value: value(0) }, { player: { id: 2 }, value: value(1) }],
        });
        const points = poolPoints(matches, () => null);

        expect(resolveResult(null, [], rules).status).toBe('incomplete');
        expect(resolveResult(points, [], rules)).toMatchObject({ status: 'tiebreak_required', ambiguousTies: [{ playerIds: [1, 2] }] });
        const fromEntity = resolveResult(points, [attempt((value) => value)], rules);
        expect(fromEntity.entries.map((entry) => entry.playerId)).toEqual([2, 1, 3]);
        expect(resolveResult(points, [attempt((value) => String(value))], rules)).toEqual(fromEntity);
    });
});
