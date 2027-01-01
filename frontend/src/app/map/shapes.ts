/** The map's files made into shapes, and their geometry: see scripts/map/README.md. */
import { Pin, View } from './map';

const RAD = Math.PI / 180;

/** Mercator, with y in the same unit as longitude and growing southwards. */
export const mercator = (lat: number) =>
  -Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * RAD) / 2)) / RAD;
export const latitude = (y: number) => (2 * Math.atan(Math.exp(-y * RAD)) - Math.PI / 2) / RAD;

export function km(a: Pin, b: Pin): number {
  const h =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** West, south, east, north. */
export type Box = [number, number, number, number];

export interface Shape {
  id: string;
  sv: string;
  en: string;
  /** Where the name goes. */
  at: [number, number];
  /** The outline is a line around tiny scattered islands: all inside is the country. */
  group?: boolean;
  /** A lower one matters more. */
  rank: number;
  /** Longitude and latitude by turns. */
  rings: Float32Array[];
  boxes: Box[];
  box: Box;
  /** Around the largest ring. */
  main: Box;
  /** The largest ring and what lies near, with some room: not what is overseas. */
  view: View;
}

interface Geometry {
  type: string;
  id?: string;
  arcs: unknown[];
  properties?: { sv: string; en: string; at: [number, number]; rank: number; group?: boolean };
}

export interface Topology {
  transform: { scale: [number, number]; translate: [number, number] };
  arcs: [number, number][][];
  objects: Record<string, { geometries: Geometry[] }>;
}

/** Joins the arcs of a ring or a line; `~i` is arc i backwards. */
function joiner(topology: Topology): (indexes: number[]) => Float32Array {
  const [sx, sy] = topology.transform.scale;
  const [tx, ty] = topology.transform.translate;
  const arcs = topology.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty] as const);
  });
  return (indexes) => {
    const points: number[] = [];
    for (const index of indexes) {
      const arc = index < 0 ? [...arcs[~index]].reverse() : arcs[index];
      // An arc begins where the one before ends.
      for (const [x, y] of points.length ? arc.slice(1) : arc) {
        points.push(x, y);
      }
    }
    return Float32Array.from(points);
  };
}

function boxOf(ring: Float32Array): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    box[0] = Math.min(box[0], ring[i]);
    box[1] = Math.min(box[1], ring[i + 1]);
    box[2] = Math.max(box[2], ring[i]);
    box[3] = Math.max(box[3], ring[i + 1]);
  }
  return box;
}

const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];

export function areaShapes(topology: Topology): Shape[] {
  const join = joiner(topology);
  return topology.objects['areas'].geometries.map((geometry) => {
    const polygons = (
      geometry.type === 'Polygon' ? [geometry.arcs] : geometry.arcs
    ) as number[][][];
    const rings = polygons.flat().map(join);
    const boxes = rings.map(boxOf);
    const size = (box: Box) => (box[2] - box[0]) * (box[3] - box[1]);
    const main = boxes.reduce((a, b) => (size(b) > size(a) ? b : a));
    const far = (main[2] - main[0] + main[3] - main[1]) * 0.27;
    const near = boxes
      .filter((b) => Math.max(b[0] - main[2], main[0] - b[2], b[1] - main[3], main[1] - b[3]) < far)
      .reduce(union, main);
    const room = Math.max(near[2] - near[0], near[3] - near[1], 0.05) * 0.05;
    return {
      id: geometry.id!,
      ...geometry.properties!,
      rings,
      boxes,
      main,
      box: boxes.reduce(union),
      view: {
        west: Math.max(-180, near[0] - room),
        south: Math.max(-85, near[1] - room),
        east: Math.min(180, near[2] + room),
        north: Math.min(85, near[3] + room),
      },
    };
  });
}

/** The islands inside the groups, which are only drawn: their rings. */
export function isletRings(topology: Topology): Float32Array[] {
  return topology.objects['islets'] ? lines(topology, 'islets') : [];
}

export function lines(topology: Topology, object: string): Float32Array[] {
  const join = joiner(topology);
  return topology.objects[object].geometries.flatMap((geometry) => {
    // A geometry without a type has nothing to draw.
    if (!geometry.type) {
      return [];
    }
    const depth = { LineString: 0, MultiLineString: 1, Polygon: 1, MultiPolygon: 2 }[
      geometry.type
    ]!;
    return ([geometry.arcs].flat(depth) as number[][]).map(join);
  });
}

/** Whether the pin is inside the outline, with no margin. */
export function inside(shape: Shape, { lat, lon }: Pin): boolean {
  let within = false;
  shape.rings.forEach((ring, k) => {
    const box = shape.boxes[k];
    if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) {
      return;
    }
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if (
        ring[i + 1] > lat !== ring[j + 1] > lat &&
        lon < ((ring[j] - ring[i]) * (lat - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]
      ) {
        within = !within;
      }
    }
  });
  return within;
}

/** Whether an outline passes within `reach` of the pin, in degrees of longitude. */
export function borderNear(shapes: Shape[], pin: Pin, reach: number): boolean {
  return shapes.some((shape) => borderAway(shape, pin, reach) <= reach);
}

/** How far the pin is from the outline, in degrees of longitude; Infinity beyond `reach`. */
export function borderAway(shape: Shape, pin: Pin, reach: number): number {
  const x = pin.lon;
  const y = mercator(pin.lat);
  const south = latitude(y + reach);
  const north = latitude(y - reach);
  let least = Infinity;
  shape.rings.forEach((ring, k) => {
    const box = shape.boxes[k];
    if (x + reach < box[0] || x - reach > box[2] || north < box[1] || south > box[3]) {
      return;
    }
    for (let i = 0; i + 3 < ring.length; i += 2) {
      const ax = ring[i] - x;
      const ay = mercator(ring[i + 1]) - y;
      const dx = ring[i + 2] - x - ax;
      const dy = mercator(ring[i + 3]) - y - ay;
      const length = dx * dx + dy * dy;
      const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length)) : 0;
      least = Math.min(least, Math.hypot(ax + t * dx, ay + t * dy));
    }
  });
  return least <= reach ? least : Infinity;
}
