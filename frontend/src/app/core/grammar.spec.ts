import { describe, expect, it } from 'vitest';

import { formatPoints, leadsTheTable, pointsWord } from './grammar';

describe('grammar helpers', () => {
  it('pluralises points', () => {
    expect(pointsWord(1)).toBe('point');
    expect(pointsWord('1')).toBe('point');
    expect(pointsWord(0)).toBe('points');
    expect(pointsWord(12)).toBe('points');
    expect(formatPoints(1)).toBe('1 point');
    expect(formatPoints(72)).toBe('72 points');
  });

  it('uses singular verb for the table leader', () => {
    expect(leadsTheTable('Thandi Mokoena', 1)).toBe('Thandi Mokoena leads the table on 1 point');
    expect(leadsTheTable('Thandi Mokoena', 96)).toBe(
      'Thandi Mokoena leads the table on 96 points',
    );
  });
});
