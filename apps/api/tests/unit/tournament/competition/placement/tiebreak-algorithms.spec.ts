import { BadRequestException } from '@nestjs/common';

import { assertAlgorithmApplies, computeTiebreakValues } from '@tournament/competition/placement/tiebreak-algorithms';

describe('tiebreak algorithms', () => {
  const evidence = [
    { playerId: 1, averagePercentage: 93.123456, seed: 5 },
    { playerId: 2, averagePercentage: null, seed: 2 },
  ];

  it('ranks the match average higher-wins and leaves no average empty', () => {
    expect([...computeTiebreakValues('MatchAveragePercentage', evidence)]).toEqual([[1, 93.1235], [2, null]]);
  });

  it('turns the lower seed into the higher value', () => {
    expect([...computeTiebreakValues('DivisionSeed', evidence)]).toEqual([[1, -5], [2, -2]]);
  });

  it('refuses the match average for a pool, whose players played different songs', () => {
    expect(assertAlgorithmApplies('DivisionSeed', 'phase_group')).toBe('DivisionSeed');
    expect(() => assertAlgorithmApplies('MatchAveragePercentage', 'phase_group')).toThrow(BadRequestException);
    expect(() => assertAlgorithmApplies('Coin', 'match')).toThrow(BadRequestException);
  });
});
