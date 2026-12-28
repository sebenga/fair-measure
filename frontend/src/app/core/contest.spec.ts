import { describe, expect, it } from 'vitest';

import {
  acceptFor,
  blendWeights,
  cardPercent,
  entryType,
  markProblem,
  scorecardProblem,
  stageShares,
} from './contest';

describe('contest helpers', () => {
  it('scales stage weights to 100%', () => {
    expect(stageShares([70, 30])).toEqual([70, 30]);
    expect(stageShares(['1', '1', '1'])).toEqual([33.33, 33.33, 33.33]);
    expect(stageShares([100])).toEqual([100]);
    expect(stageShares([0, 0])).toEqual([0, 0]);
    expect(stageShares([-5, 10])).toEqual([0, 100]);
  });

  it('reads the entry type and blend weights from settings', () => {
    expect(entryType({ settings_json: { entry_type: 'image' } })).toBe('image');
    expect(entryType({ settings_json: { entry_type: 'smell' } })).toBe('none');
    expect(entryType(null)).toBe('none');
    expect(blendWeights({ settings_json: { blend_weights: { criteria: 70, votes: 30 } } })).toEqual({
      criteria: 70,
      votes: 30,
    });
    expect(blendWeights({ settings_json: { blend_weights: { criteria: 0, votes: 0 } } })).toBeNull();
    expect(blendWeights({ settings_json: {} })).toBeNull();
    expect(acceptFor('audio')).toBe('audio/*');
    expect(acceptFor('link')).toBe('');
  });

  it('matches the server card percentage', () => {
    const card = [
      { key: 'a', label: 'A', min: 0, max: 10, weight: 1 },
      { key: 'b', label: 'B', min: 1, max: 5, weight: 3 },
    ];
    expect(cardPercent(card, { a: 10, b: 1 })).toBe(25);
    expect(cardPercent(card, { a: 5, b: 5 })).toBe(87.5);
    expect(cardPercent(card, { a: 99, b: 99 })).toBe(100);
    expect(cardPercent([], {})).toBe(0);
  });

  it('flags scorecards and marks that cannot be saved', () => {
    expect(scorecardProblem([])).toBe('Add at least one criterion.');
    expect(scorecardProblem([{ label: 'Taste', min: 5, max: 5, weight: 1 }])).toContain('max');
    expect(
      scorecardProblem([
        { label: 'Taste', min: 0, max: 10, weight: 1 },
        { label: 'taste', min: 0, max: 10, weight: 1 },
      ]),
    ).toContain('twice');
    expect(scorecardProblem([{ label: 'Taste', min: 0, max: 10, weight: 1 }])).toBeNull();
    const card = [{ key: 'taste', label: 'Taste', min: 0, max: 10, weight: 1 }];
    expect(markProblem(card, { taste: null })).toBe('Give a mark for Taste.');
    expect(markProblem(card, { taste: 11 })).toBe('Taste must be 0 to 10.');
    expect(markProblem(card, { taste: 7 })).toBeNull();
  });
});
