/** Which mark a press means. */
import { Pin, Target, markId } from './map';
import { Shape, borderAway, inside, mercator } from './shapes';

/** A mark smaller than this across, in pixels, is hard to hit: it can also be pressed beside. */
const SMALL = 22;
/** How far from a small mark's middle that is, where nothing else is marked, as in the sea. */
const REACH = 22;
/**
 * The same, inside a marked area that is not small: a circle of 24 pixels, the least that a finger
 * should have, and no more, so that a press well inside the large one means the large one.
 */
const WITHIN = 12;
/** How near a border must be to a press beside all marks, in pixels. */
const FINGER = 24;

interface Spot {
  id: string;
  shape?: Shape;
  /** From the press to the middle, and across, in pixels. */
  far: number;
  size: number;
}

/**
 * The mark that a press at `pin` means, with `scale` pixels to a degree:
 * 1. a small one that the press is inside;
 * 2. else the small one with the nearest middle, if within 22 pixels, or within 12 when the press
 *    is inside a large one;
 * 3. else the large one that the press is inside, and else the one with the nearest border, if
 *    within 24 pixels.
 */
export function pressedMark(
  marks: Target[],
  shapeOf: (area: string) => Shape | undefined,
  pin: Pin,
  scale: number,
): string | null {
  const far = (lon: number, y: number) =>
    Math.hypot((lon - pin.lon) * scale, (y - mercator(pin.lat)) * scale);
  const spots = marks.flatMap((mark): Spot[] => {
    const id = markId(mark);
    if (!('area' in mark)) {
      return [{ id, far: far(mark.lon, mercator(mark.lat)), size: 0 }];
    }
    const shape = shapeOf(mark.area);
    if (!shape) {
      return [];
    }
    const [west, south, east, north] = shape.main;
    const top = mercator(north);
    const bottom = mercator(south);
    const size = Math.max(east - west, bottom - top) * scale;
    return [{ id, shape, far: far((west + east) / 2, (top + bottom) / 2), size }];
  });
  const within = ({ shape }: Spot) => !!shape && inside(shape, pin);
  const small = spots.filter(({ size }) => size < SMALL);
  const own = small.find(within);
  if (own) {
    return own.id;
  }
  const large = spots.find((spot) => spot.size >= SMALL && within(spot));
  const reach = large ? WITHIN : REACH;
  const near = small.filter((spot) => spot.far < reach).sort((a, b) => a.far - b.far)[0];
  const hit = near ?? large ?? nearest(spots, pin, FINGER / scale);
  return hit?.id ?? null;
}

/** The one whose border is nearest, if within `reach`: as off a coast. */
function nearest(spots: Spot[], pin: Pin, reach: number): Spot | undefined {
  let found: Spot | undefined;
  let least = reach;
  for (const spot of spots) {
    const away = spot.shape ? borderAway(spot.shape, pin, least) : Infinity;
    if (away <= least) {
      found = spot;
      least = away;
    }
  }
  return found;
}
