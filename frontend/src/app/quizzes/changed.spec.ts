import { changed } from './changed';

describe('changed', () => {
  const now = new Date(2026, 11, 27, 18, 0);
  const at = (...parts: [number, number, number, number, number]) =>
    new Date(...parts).toISOString();

  it('gives the time of a change today', () => {
    expect(changed(at(2026, 11, 27, 14, 5), 'en', now)).toEqual({
      key: 'quizzes.changedToday',
      params: { time: '2:05 PM' },
    });
  });

  it('gives the date of an earlier change, with the year only when it is another', () => {
    expect(changed(at(2026, 11, 12, 9, 0), 'en', now).params['date']).toBe('December 12');
    expect(changed(at(2025, 11, 12, 9, 0), 'en', now).params['date']).toBe('December 12, 2025');
  });
});
