import { Player } from '@tournament-hub/persistence';

import { openAttempt } from '@tournament/competition/placement/tiebreak-attempts';

const TIE = { playerIds: [4, 9], fromPlacement: 1, toPlacement: 2 };
const MANUAL = { song: null, algorithm: null };
const players = (...ids: number[]) => ids.map((id) => ({ id }) as Player);

describe('openAttempt', () => {
    it('accepts the tied players in whatever order they are named', () => {
        expect(openAttempt([], [TIE], players(9, 4), MANUAL).standings.map((standing) => standing.player.id)).toEqual([9, 4]);
        expect(openAttempt([], [TIE], players(4, 9), MANUAL).kind).toBe('manual');
    });

    it('refuses any other group', () => {
        expect(() => openAttempt([], [TIE], players(4, 8), MANUAL)).toThrow('exactly one currently ambiguous');
        expect(() => openAttempt([], [TIE], players(4), MANUAL)).toThrow('exactly one currently ambiguous');
        expect(() => openAttempt([], [TIE], players(4, 4), MANUAL)).toThrow('exactly one currently ambiguous');
    });
});
