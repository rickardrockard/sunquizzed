import { describe, expect, it } from 'vitest';
import { pressedMark } from './press';
import { Topology, areaShapes, borderNear, inside, latitude, mercator } from './shapes';
import { Pin, View } from './map';

/** Over the shapes that the server sends, with the whole continent in view. */

interface Node {
  cwd(): string;
  getBuiltinModule(name: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string };
}
const node = (globalThis as unknown as { process: Node }).process;
const read = <T>(file: string): T =>
  JSON.parse(
    node
      .getBuiltinModule('node:fs')
      .readFileSync(`${node.cwd()}/../backend/src/main/resources/${file}`, 'utf8'),
  ) as T;

const countries = areaShapes(read<Topology>('map/countries.json'));
const byId = new Map(countries.map((shape) => [shape.id, shape]));
const shapeOf = (id: string) => byId.get(id);
const facts = read<Record<string, { continents: string[]; state?: boolean }>>('map/facts.json');

/** Beyond this from its border, in pixels, a press is clearly inside a country. */
const CLEARLY = 12;

function continent(name: string) {
  const quiz = read<{ questions: { design: { rows: { blocks: { view?: View }[] }[][] } }[] }>(
    `ready-quizzes/${name}-countries.json`,
  );
  const view = quiz.questions[0].design.rows[1][0].blocks[0].view!;
  const ids = countries
    .map(({ id }) => id)
    .filter((id) => facts[id]?.state && facts[id].continents.includes(name));
  return { view, ids, marks: ids.map((area) => ({ area })) };
}

/** A map of that size showing all of the continent: what a press at a pixel means. */
function map(name: string, width: number, height: number) {
  const { view, ids, marks } = continent(name);
  const top = mercator(view.north);
  const bottom = mercator(view.south);
  const scale = Math.min(width / (view.east - view.west), height / (bottom - top));
  const pin = (x: number, y: number) => ({
    lon: (view.west + view.east) / 2 + (x - width / 2) / scale,
    lat: latitude((top + bottom) / 2 + (y - height / 2) / scale),
  });
  const press = (x: number, y: number) => pressedMark(marks, shapeOf, pin(x, y), scale);
  /** The middle of a country's largest part, in pixels of the map. */
  const middle = (id: string): [number, number] => {
    const [west, south, east, north] = shapeOf(id)!.main;
    return [
      width / 2 + ((west + east) / 2 - (view.west + view.east) / 2) * scale,
      height / 2 + ((mercator(north) + mercator(south) - top - bottom) / 2) * scale,
    ];
  };
  const size = (id: string) => {
    const [west, south, east, north] = shapeOf(id)!.main;
    return Math.max(east - west, mercator(south) - mercator(north)) * scale;
  };
  return { ids, scale, pin, press, middle, size };
}

/** The points of a circle around a country's middle, every second pixel. */
function around([x, y]: [number, number], radius: number): [number, number][] {
  const points: [number, number][] = [];
  for (let dx = -radius; dx <= radius; dx += 2) {
    for (let dy = -radius; dy <= radius; dy += 2) {
      if (Math.hypot(dx, dy) < radius) {
        points.push([x + dx, y + dy]);
      }
    }
  }
  return points;
}

describe.each([
  ['africa', 360, 420],
  ['africa', 900, 700],
  ['europe', 360, 420],
  ['europe', 900, 700],
])('a press on the map of %s, %i by %i', (name, width, height) => {
  const { ids, scale, pin, press, middle, size } = map(name, width, height);

  it('clearly inside a country selects that country', () => {
    const wrong: string[] = [];
    let tried = 0;
    // Coarser on the large map: about as many points on each, for a slow machine's sake.
    const step = Math.ceil(width / 130);
    for (let x = 1; x < width; x += step) {
      for (let y = 1; y < height; y += step) {
        const at = pin(x, y);
        const id = ids.find((each) => inside(shapeOf(each)!, at));
        if (!id || borderNear([shapeOf(id)!], at, CLEARLY / scale)) {
          continue;
        }
        tried++;
        const got = press(x, y);
        if (got !== id) {
          wrong.push(`${id} at ${x},${y} gave ${got}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tried).toBeGreaterThan(100);
  });

  it('within 12 pixels of a small country selects it, or a small one that is nearer', () => {
    const small = ids.filter((id) => size(id) < 22);
    const wrong: string[] = [];
    for (const id of small) {
      const [cx, cy] = middle(id);
      for (const [x, y] of around([cx, cy], 12)) {
        const got = press(x, y)!;
        const [gx, gy] = middle(got);
        const nearer =
          small.includes(got) &&
          (inside(shapeOf(got)!, pin(x, y)) ||
            Math.hypot(gx - x, gy - y) <= Math.hypot(cx - x, cy - y));
        if (got !== id && !nearer) {
          wrong.push(`${id} at ${x},${y} gave ${got}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(small.length).toBeGreaterThan(0);
  });
});

it.each(['africa', 'europe', 'south-america'])(
  'in the sea off one coast of %s selects the country of that coast',
  (name) => {
    const { ids, scale, pin, press, middle, size } = map(name, 360, 420);
    const small = ids.filter((id) => size(id) < 22).map(middle);
    const within = (id: string, at: Pin, pixels: number) =>
      borderNear([shapeOf(id)!], at, pixels / scale);
    const wrong: string[] = [];
    let tried = 0;
    for (let x = 1; x < 360; x += 5) {
      for (let y = 1; y < 420; y += 5) {
        const at = pin(x, y);
        // The circles of the small ones are another rule, above.
        if (small.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 22)) {
          continue;
        }
        const [id, ...others] = ids.filter((each) => within(each, at, 9));
        if (!id || others.length || !within(id, at, 4) || countries.some((c) => inside(c, at))) {
          continue;
        }
        tried++;
        const got = press(x, y);
        if (got !== id) {
          wrong.push(`${id} at ${x},${y} gave ${got}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tried).toBeGreaterThan(100);
  },
);

it('a place in a country is pressed at itself, and the country beside it', () => {
  const marks = [{ area: 'TZ' }, { lat: -6, lon: 35, place: 'p1' }];
  // 5 pixels to a degree: 10 and 15 pixels east of the place.
  const press = (lon: number) => pressedMark(marks, shapeOf, { lat: -6, lon }, 5);
  expect(press(37)).toBe('p1');
  expect(press(38)).toBe('TZ');
});

/** Small ones, and islands, of which those in another country are the hardest. */
it.each([
  ['africa', ['BI', 'RW', 'SZ', 'LS', 'GM', 'CV', 'KM', 'MU', 'SC', 'ST']],
  ['europe', ['LU', 'MT', 'VA', 'SM', 'AD', 'LI', 'MC']],
])('leaves a finger room for the small ones of %s without zooming', (name, small) => {
  const { press, middle, ids } = map(name, 360, 420);
  for (const id of small) {
    expect(ids, id).toContain(id);
    // Pixels that select it, out of all near it: a circle of 16 across has 200.
    const own = around(middle(id), 30).filter(([x, y]) => press(x, y) === id).length * 4;
    expect(own, id).toBeGreaterThanOrEqual(200);
  }
});
