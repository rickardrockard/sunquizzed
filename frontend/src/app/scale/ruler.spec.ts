import { describe, expect, it } from 'vitest';
import { distance, fitting, measured, ranks, ruler, spread, written } from './ruler';

describe('the measures of a scale', () => {
  it('chooses whole years, and marks round ones beside the ends', () => {
    const years = ruler({ min: 1900, max: 2000 });

    expect(years.at(0.694)).toBe(1969);
    expect(years.step(2000, 1)).toBe(2000);
    expect(years.ticks).toEqual([1900, 1920, 1940, 1960, 1980, 2000]);
  });

  it('keeps the decimals of the ends, and divides a short scale finely', () => {
    expect(ruler({ min: 0, max: 2.5 }).at(0.5)).toBe(1.3);
    expect(ruler({ min: 0, max: 10 }).step(3, 1)).toBe(3.1);
  });

  it('takes steps as many times larger on a growing scale', () => {
    const people = ruler({ min: 1000, max: 1_000_000_000, growing: true });

    expect(people.position(1_000_000)).toBeCloseTo(0.5);
    expect(people.at(0.5)).toBe(1_000_000);
    expect(people.step(1000, 1)).toBe(1010);
    expect(people.step(1_000_000, 1)).toBe(1_010_000);
  });

  it('goes from 0 to 1 between words, with no marks', () => {
    const words = ruler({ low: 'few', high: 'many' });

    expect(words.at(0.25)).toBe(0.25);
    expect(words.ticks).toEqual([]);
  });

  it('writes numbers as the language does, years without a gap', () => {
    expect(written(1969, 'sv', { min: 1900, max: 2000 })).toBe('1969');
    expect(measured(2.5, 'sv', { min: 0, max: 10, unit: 'km' })).toBe('2,5\u00a0km');
    expect(written(1_500_000, 'en', { min: 0, max: 2_000_000 })).toBe('1,500,000');
  });

  it('writes years before Christ, and after where the scale has both', () => {
    const both = { min: -5000, max: 500, years: true };
    expect(written(-30, 'sv', both)).toBe('30\u00a0f.Kr.');
    expect(written(-30, 'en', both)).toBe('30\u00a0BC');
    expect(written(476, 'sv', both)).toBe('476\u00a0e.Kr.');
    expect(written(476, 'en', both)).toBe('476\u00a0AD');
    expect(written(0, 'en', both)).toBe('0');
    expect(written(1969, 'en', { min: 1900, max: 2000, years: true })).toBe('1969');
    // Between two years there is only a number.
    expect(distance(-30, 30, 'sv', both)).toBe('60');
    // Every year of a long time can be chosen.
    expect(ruler(both).step(-30, 1)).toBe(-29);
  });

  it('draws a falling scale with the larger end first', () => {
    const falling = ruler({ min: 0, max: 5000, falling: true });

    expect(falling.position(5000)).toBe(0);
    expect(falling.position(0)).toBe(1);
    expect(falling.at(0.2)).toBe(4000);
    // Along the line is down in value.
    expect(falling.step(4000, 1)).toBe(3995);
    expect(falling.ticks).toEqual([5000, 4000, 3000, 2000, 1000, 0]);
    expect(ranks({ a: 1, b: 2 }, true)).toEqual({ a: 2, b: 1 });
  });

  it('says how far off in the unit, and in percent on a growing scale', () => {
    expect(distance(1967, 1969, 'en', { min: 1900, max: 2000 })).toBe('2');
    expect(distance(50, 100, 'en', { min: 1, max: 1000, growing: true })).toBe('100\u00a0%');
  });

  it('gives equal values the same place in the order', () => {
    expect(ranks({ a: 5, b: 1, c: 5 })).toEqual({ a: 2, b: 1, c: 2 });
  });

  it('keeps labels apart and within the line, also at one value', () => {
    expect(spread([50, 50, 52], 10, 0, 100)).toEqual([50, 60, 70]);
    expect(spread([99, 100], 10, 0, 100)).toEqual([90, 100]);
  });
});

describe('the numbers of a narrow axis', () => {
  const ticks = [1900, 1920, 1940, 1960, 1980, 2000].map((year) => ({
    at: year - 1900,
    text: String(year),
  }));
  const written = (width: number) => fitting(ticks, width).map((tick) => tick.text);

  it('are all written where there is room, and where the width is not known', () => {
    expect(written(40)).toHaveLength(6);
    expect(written(0)).toHaveLength(6);
  });

  it('are as many as fit, with the first and the last always', () => {
    expect(written(14)).toEqual(['1900', '1940', '2000']);
    expect(written(3)).toEqual(['1900', '2000']);
  });

  it('puts the last on a line of its own where the two ends have no room', () => {
    const ends = [
      { at: 0, text: '5000\u00a0f.Kr.' },
      { at: 100, text: '500\u00a0e.Kr.' },
    ];

    expect(fitting(ends, 20).map((tick) => tick.below)).toEqual([undefined, undefined]);
    expect(fitting(ends, 11).map((tick) => tick.below)).toEqual([undefined, true]);
    expect(fitting(ticks, 3).at(-1)!.below).toBe(true);
  });
});
