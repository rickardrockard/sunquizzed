import { MarkLook, Target, markId } from '../../map/map';

/** The lists that the names of these marks are chosen from. */
export function listsOf(marks: Target[]): string[] {
  const lists = marks.map((mark) =>
    !('area' in mark)
      ? 'places'
      : mark.area.includes('-')
        ? `regions/${mark.area.split('-')[0]}`
        : 'countries',
  );
  return [...new Set(lists)];
}

/** How the marks of a `name` ask are drawn. */
export function looksOf(
  marks: Target[],
  state: {
    named: Record<string, string>;
    chosen: string | null;
    closed: boolean;
    stage: boolean;
    counts?: Record<string, number>;
    total: number;
    /** Right from before: shown as right while open. */
    fixed?: string[];
    /** Told right or wrong while open: the share of each, and what is right. */
    shares?: Record<string, number>;
    told?: Record<string, string>;
  },
): Record<string, MarkLook> {
  const { named, chosen, closed, stage, counts, total, fixed = [], shares = {}, told } = state;
  return Object.fromEntries(
    marks.map((mark): [string, MarkLook] => {
      const id = markId(mark);
      const name = named[id];
      if (stage) {
        if (!closed) {
          return [id, { state: 'open' }];
        }
        const count = counts?.[id] ?? 0;
        const share = total ? count / total : 0;
        return [id, { state: share >= 2 / 3 ? 'often' : share < 1 / 3 ? 'seldom' : 'some', count }];
      }
      if (closed) {
        return [id, { state: !name ? 'missed' : name === id ? 'right' : 'wrong' }];
      }
      if (fixed.includes(id)) {
        return [id, { state: 'right', name }];
      }
      if (shares[id] !== undefined) {
        return [id, { state: shares[id] > 0 ? 'right' : 'wrong', name: told?.[id] }];
      }
      return [id, { state: id === chosen ? 'chosen' : name ? 'named' : 'open', name }];
    }),
  );
}

/** The mark without a name that is nearest to where the player is, or null when all have one. */
export function nextMark(
  marks: Target[],
  named: Record<string, string>,
  from: string | null,
  position: (mark: Target) => { lat: number; lon: number } | null,
  middle: { lat: number; lon: number },
): string | null {
  const last = marks.find((mark) => markId(mark) === from);
  const at = (last && position(last)) || middle;
  const far = (mark: Target) => {
    const spot = position(mark);
    return spot
      ? Math.hypot((spot.lon - at.lon) * Math.cos((at.lat * Math.PI) / 180), spot.lat - at.lat)
      : Infinity;
  };
  const left = marks.filter((mark) => !Object.hasOwn(named, markId(mark)) && mark !== last);
  const next = left.sort((a, b) => far(a) - far(b))[0];
  if (next) {
    return markId(next);
  }
  // The one just left may be the only one without a name, as after it was cleared.
  return last && !Object.hasOwn(named, markId(last)) ? markId(last) : null;
}
