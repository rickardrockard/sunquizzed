/** Draws the map on a canvas. All colours are the theme's. */
import { MarkLook, Pin, Target, markId } from './map';
import { MapData, Place, countryOf } from './map-data';
import { Box, Shape, mercator } from './shapes';

/** The middle of what is shown, `y` in Mercator, and pixels per degree. */
export interface Camera {
  x: number;
  y: number;
  s: number;
}

export interface Scene {
  layers: ReadonlySet<string>;
  country?: string;
  marks: Target[];
  right: Target | null;
  pin: Pin | null;
  others: (Pin & { share: number })[];
  asked: boolean;
  /** By mark id: how those that are named, or were to be, are drawn. */
  looks: Record<string, MarkLook>;
}

const COLOURS = [
  'sea',
  'land',
  'coast',
  'border',
  'region',
  'water',
  'town',
  'ink',
  'halo',
  'mark',
  'mark-line',
  'chosen',
  'named',
  'named-line',
  'wrong',
  'wrong-line',
  'right',
  'right-line',
  'pin',
  'other',
  'pin-line',
] as const;
export type Colours = Record<(typeof COLOURS)[number], string> & { font: string };

/** As the browser has them now, light or dark. */
export function colours(element: HTMLElement): Colours {
  const probe = element.appendChild(document.createElement('i'));
  probe.hidden = true;
  probe.style.fontFamily = 'var(--font-body)';
  const read = (name: string) => {
    probe.style.color = `var(--map-${name})`;
    return getComputedStyle(probe).color;
  };
  const found = Object.fromEntries(COLOURS.map((name) => [name, read(name)])) as Colours;
  found.font = getComputedStyle(probe).fontFamily || 'sans-serif';
  probe.remove();
  return found;
}

type State = MarkLook['state'];

/** By state: the fill, the line around, and whether it is striped too. */
const LOOKS: Record<State, [keyof Colours, keyof Colours, boolean]> = {
  open: ['mark', 'mark-line', true],
  chosen: ['chosen', 'pin', false],
  named: ['named', 'named-line', false],
  right: ['right', 'right-line', false],
  often: ['right', 'right-line', false],
  wrong: ['wrong', 'wrong-line', false],
  seldom: ['wrong', 'wrong-line', true],
  missed: ['mark', 'mark-line', true],
  some: ['mark', 'mark-line', false],
};

const SIGNS: Partial<Record<State, string>> = { right: '✓ ', wrong: '✗ ', missed: '– ' };

/** What is written at a mark: the chosen name while open, the right one once closed. */
function labelOf(data: MapData, id: string, look: MarkLook): string {
  if (look.state === 'open' || look.state === 'chosen' || look.state === 'named') {
    return look.name ? data.nameOf(look.name) : '';
  }
  const name = `${SIGNS[look.state] ?? ''}${data.nameOf(look.name ?? id)}`;
  return look.count === undefined ? name : `${name} ${look.count}`;
}

/** Outlines as drawn, kept by how much of their detail is left out. */
const paths = new WeakMap<Shape, Map<number, Path2D>>();

function trace(path: Path2D, ring: Float32Array, tolerance: number): void {
  let x = ring[0];
  let y = ring[1];
  path.moveTo(x, mercator(y));
  for (let i = 2; i < ring.length; i += 2) {
    const nx = ring[i];
    const ny = ring[i + 1];
    if (i < ring.length - 2 && Math.abs(nx - x) < tolerance && Math.abs(ny - y) < tolerance) {
      continue;
    }
    x = nx;
    y = ny;
    path.lineTo(x, mercator(y));
  }
}

function outline(shape: Shape, tolerance: number): Path2D {
  let kept = paths.get(shape);
  if (!kept) {
    paths.set(shape, (kept = new Map()));
  }
  let path = kept.get(tolerance);
  if (!path) {
    path = new Path2D();
    for (const [i, ring] of shape.rings.entries()) {
      const box = shape.boxes[i];
      // Far out, small islands are not seen.
      if (tolerance && i && Math.max(box[2] - box[0], box[3] - box[1]) < tolerance * 1.5) {
        continue;
      }
      trace(path, ring, tolerance);
      path.closePath();
    }
    kept.set(tolerance, path);
  }
  return path;
}

const isletPaths = new WeakMap<Float32Array[], Path2D>();

function islets(rings: Float32Array[]): Path2D {
  let path = isletPaths.get(rings);
  if (!path) {
    path = new Path2D();
    for (const ring of rings) {
      trace(path, ring, 0);
      path.closePath();
    }
    isletPaths.set(rings, path);
  }
  return path;
}

const water = new WeakMap<object, { rivers: Path2D; lakes: Path2D }>();

export function paint(
  c: CanvasRenderingContext2D,
  data: MapData,
  scene: Scene,
  camera: Camera,
  width: number,
  height: number,
  ratio: number,
  colour: Colours,
): void {
  const { x, y, s } = camera;
  // Everything larger on a large map, as the big screen is read from far off.
  const u = Math.max(1, Math.min(1.75, Math.min(width, height) / 420));
  const west = x - width / 2 / s;
  const east = x + width / 2 / s;
  const north = y - height / 2 / s;
  const south = y + height / 2 / s;
  const seen = ([w, so, e, no]: Box) =>
    e > west && w < east && mercator(so) > north && mercator(no) < south;
  const px = (lon: number, lat: number): [number, number] => [
    (lon - x) * s + width / 2,
    (mercator(lat) - y) * s + height / 2,
  ];
  const toScreen = () => c.setTransform(ratio, 0, 0, ratio, 0, 0);
  const toMap = () =>
    c.setTransform(
      s * ratio,
      0,
      0,
      s * ratio,
      (width / 2 - x * s) * ratio,
      (height / 2 - y * s) * ratio,
    );
  // Far out, lines are one pixel of the screen wide: wider ones take a slow phone far too long.
  const line = (pixels: number) => (c.lineWidth = s < 14 ? 1 / (ratio * s) : (pixels * u) / s);

  // Detail smaller than a pixel is left out, in a few steps so that outlines are kept.
  const tolerance = [0.4, 0.2, 0.1, 0.05, 0.025].find((step) => step <= 0.8 / s) ?? 0;
  const { layers, country, marks, right } = scene;
  const countries = data
    .countries()
    .filter(
      (shape) => seen(shape.box) && (!country || layers.has('around') || shape.id === country),
    );
  const regions = country ? data.regions(country) : [];
  const rightShape = right && 'area' in right ? data.shape(right.area) : undefined;
  const marked = marks.flatMap((mark) =>
    'area' in mark && mark.area !== rightShape?.id ? (data.shape(mark.area) ?? []) : [],
  );
  const lookOf = (id: string): MarkLook => scene.looks[id] ?? { state: 'open' };

  toScreen();
  c.fillStyle = colour.sea;
  c.fillRect(0, 0, width, height);
  toMap();
  c.lineJoin = 'round';
  // A group of tiny islands is a thin line on the sea, with its islands as land.
  const solid = countries.filter((shape) => !shape.group);
  const land = solid.map((shape) => outline(shape, tolerance));
  if (!layers.has('borders')) {
    // The coasts alone: what is inside the land is covered by the land.
    c.strokeStyle = colour.coast;
    c.lineWidth = 2.4 / s;
    land.forEach((path) => c.stroke(path));
  }
  c.fillStyle = c.strokeStyle = colour.land;
  c.lineWidth = 0.7 / s;
  for (const path of land) {
    c.fill(path, 'evenodd');
    if (!layers.has('borders')) {
      c.stroke(path);
    }
  }
  const groups = countries.filter((shape) => shape.group);
  if (groups.length) {
    c.strokeStyle = colour.border;
    line(1);
    groups.forEach((shape) => c.stroke(outline(shape, tolerance)));
  }
  for (const shape of marked) {
    c.fillStyle = colour[LOOKS[lookOf(shape.id).state][0]];
    c.fill(outline(shape, tolerance), 'evenodd');
  }
  if (rightShape) {
    c.fillStyle = colour.right;
    c.fill(outline(rightShape, tolerance), 'evenodd');
  }
  if (groups.length) {
    // The islands of all groups in one path: they are few and small.
    const shown = islets(data.islets());
    c.fillStyle = colour.land;
    c.strokeStyle = colour.coast;
    line(1);
    c.fill(shown);
    c.stroke(shown);
  }
  const lakes = layers.has('water') ? data.water() : null;
  if (lakes) {
    let kept = water.get(lakes);
    if (!kept) {
      kept = { rivers: new Path2D(), lakes: new Path2D() };
      for (const river of lakes.rivers) {
        trace(kept.rivers, river, 0.03);
      }
      for (const lake of lakes.lakes) {
        trace(kept.lakes, lake, 0.03);
        kept.lakes.closePath();
      }
      water.set(lakes, kept);
    }
    c.fillStyle = colour.sea;
    c.fill(kept.lakes);
    c.strokeStyle = colour.water;
    line(1.2);
    c.stroke(kept.rivers);
  }
  if (layers.has('regions')) {
    c.strokeStyle = colour.region;
    line(1);
    regions.forEach((shape) => c.stroke(outline(shape, tolerance)));
  }
  if (layers.has('borders')) {
    c.strokeStyle = colour.border;
    line(1.1);
    land.forEach((path) => c.stroke(path));
  }
  // Marked areas are striped, so that colour is not all that tells them.
  for (const shape of marked) {
    const path = outline(shape, tolerance);
    const { state } = lookOf(shape.id);
    const [, edge, striped] = LOOKS[state];
    if (striped) {
      c.save();
      c.clip(path, 'evenodd');
      toScreen();
      c.strokeStyle = colour[edge];
      c.lineWidth = 2 * u;
      c.beginPath();
      for (let at = -height; at < width; at += 9 * u) {
        c.moveTo(at, height);
        c.lineTo(at + height, 0);
      }
      c.stroke();
      c.restore();
    }
    c.strokeStyle = colour[edge];
    line(state === 'chosen' ? 4 : 2);
    c.stroke(path);
  }
  if (rightShape) {
    c.strokeStyle = colour['right-line'];
    line(2.5);
    c.stroke(outline(rightShape, tolerance));
  }
  toScreen();

  // A ring around what is too small to be seen.
  for (const [shape, stroke] of [
    ...marked.map((shape) => [shape, colour[LOOKS[lookOf(shape.id).state][1]]] as const),
    ...(rightShape ? [[rightShape, colour['right-line']] as const] : []),
  ]) {
    const [w, so, e, no] = shape.main;
    const [ax, ay] = px(w, no);
    const [bx, by] = px(e, so);
    if (Math.max(bx - ax, by - ay) < 22 * u) {
      c.strokeStyle = stroke;
      c.lineWidth = 3 * u;
      c.setLineDash(shape === rightShape ? [] : [6 * u, 4 * u]);
      c.beginPath();
      c.arc((ax + bx) / 2, (ay + by) / 2, 17 * u, 0, 7);
      c.stroke();
      c.setLineDash([]);
    }
  }

  /* Towns and names: a name is left out where another already is. */
  const taken: Box[] = [];
  const write = (
    text: string,
    at: [number, number],
    size: number,
    weight: number,
    align: 'center' | 'left' = 'center',
    always = false,
  ) => {
    c.font = `${weight} ${size * u}px ${colour.font}`;
    const wide = c.measureText(text).width;
    const left = align === 'left' ? at[0] : at[0] - wide / 2;
    const box: Box = [left - 2, at[1] - size * u * 0.7, left + wide + 2, at[1] + size * u * 0.7];
    if (
      !always &&
      taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])
    ) {
      return;
    }
    taken.push(box);
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 3.5 * u;
    c.strokeStyle = colour.halo;
    c.strokeText(text, left, at[1]);
    c.fillStyle = colour.ink;
    c.fillText(text, left, at[1]);
  };

  // What is marked has no name until the question is closed.
  const unnamed = new Set(marked.map((shape) => shape.id));
  const places: [Place, number, number][] = [];
  const enough = 9000 / Math.pow(s / u, 1.25);
  for (const place of data.places()) {
    if (
      !layers.has(place.capital ? 'capitals' : 'towns') ||
      (!place.capital && place.people < enough)
    ) {
      continue;
    }
    if (country && !layers.has('around') && place.country !== country) {
      continue;
    }
    const at = px(place.lon, place.lat);
    if (at[0] < 0 || at[1] < 0 || at[0] > width || at[1] > height) {
      continue;
    }
    places.push([place, ...at]);
    c.fillStyle = colour.town;
    c.strokeStyle = colour.halo;
    c.lineWidth = 1.5 * u;
    c.beginPath();
    c.arc(at[0], at[1], (place.capital ? 4 : 2.5) * u, 0, 7);
    c.stroke();
    c.fill();
  }

  if (rightShape) {
    // Its name, whatever the layers, and it comes first.
    write(`✓ ${data.name(rightShape)}`, px(...rightShape.at), 15, 700, 'center', true);
  }
  const area = (shape: Shape, size: number) => {
    if (shape === rightShape || unnamed.has(shape.id)) {
      return;
    }
    const name = data.name(shape);
    if (!name) {
      return;
    }
    c.font = `700 ${size * u}px ${colour.font}`;
    const room = (shape.main[2] - shape.main[0]) * s * 1.3 + (s > 25 ? 50 : 0);
    if (c.measureText(name).width < room) {
      write(name, px(...shape.at), size, 700);
    }
  };
  if (layers.has('regionNames')) {
    [...regions].sort((a, b) => a.rank - b.rank).forEach((shape) => area(shape, 12));
  }
  if (layers.has('names')) {
    [...countries]
      .sort((a, b) => a.rank - b.rank)
      .filter((shape) => !(layers.has('regionNames') && shape.id === country))
      .forEach((shape) => area(shape, 13));
  }
  if (layers.has('townNames')) {
    const gives = givesAway(data, scene.asked);
    for (const [place, ax, ay] of places) {
      if (!gives(place)) {
        write(data.name(place), [ax + 7 * u, ay], 12, 400, 'left');
      }
    }
  }

  /* What is marked or right at a place, and the pins. */
  const at = right && !('area' in right) ? px(right.lon, right.lat) : null;
  for (const mark of marks) {
    if (!('area' in mark)) {
      const [ax, ay] = px(mark.lon, mark.lat);
      const { state } = lookOf(markId(mark));
      c.fillStyle = colour[LOOKS[state][0]];
      c.strokeStyle = colour[LOOKS[state][1]];
      c.lineWidth = (state === 'chosen' ? 5 : 3) * u;
      c.beginPath();
      c.moveTo(ax, ay - 11 * u);
      c.lineTo(ax + 11 * u, ay);
      c.lineTo(ax, ay + 11 * u);
      c.lineTo(ax - 11 * u, ay);
      c.closePath();
      c.fill();
      c.stroke();
      // A mark that is named has its label below, from the place's id.
      if (mark.name && !scene.looks[markId(mark)]) {
        write(mark.name, [ax + 14 * u, ay], 13, 700, 'left', true);
      }
    }
  }
  // Over the marks. The chosen one and what was not right come first, where there is room for
  // only some.
  const order: State[] = ['chosen', 'wrong', 'seldom', 'missed', 'named', 'right', 'some', 'often'];
  const labelled = marks
    .flatMap((mark) => {
      const id = markId(mark);
      const look = scene.looks[id];
      const shape = 'area' in mark ? data.shape(mark.area) : undefined;
      const spot = 'area' in mark ? shape?.at : [mark.lon, mark.lat];
      return look && spot ? [{ look, text: labelOf(data, id, look), spot, area: !!shape }] : [];
    })
    .sort((a, b) => order.indexOf(a.look.state) - order.indexOf(b.look.state));
  for (const { look, text, spot, area } of labelled) {
    if (text) {
      const [x, y] = px(spot[0], spot[1]);
      const chosen = look.state === 'chosen';
      write(text, [area ? x : x + 14 * u, y], 13, 700, area ? 'center' : 'left', chosen);
    }
  }
  if (at && scene.pin) {
    c.strokeStyle = colour.pin;
    c.lineWidth = 2.5 * u;
    c.setLineDash([5 * u, 5 * u]);
    c.beginPath();
    c.moveTo(...at);
    c.lineTo(...px(scene.pin.lon, scene.pin.lat));
    c.stroke();
    c.setLineDash([]);
  }
  for (const other of scene.others) {
    const right = other.share >= 1;
    drawPin(c, px(other.lon, other.lat), 0.7 * u, colour, right ? 'right-line' : 'other', right);
  }
  if (at) {
    c.fillStyle = colour['right-line'];
    c.strokeStyle = colour['pin-line'];
    c.lineWidth = 3 * u;
    c.beginPath();
    c.arc(at[0], at[1], 10 * u, 0, 7);
    c.stroke();
    c.fill();
    tick(c, at, 1.2 * u, colour['pin-line']);
    const name = right && 'name' in right ? right.name : undefined;
    if (name) {
      write(name, [at[0] + 14 * u, at[1]], 15, 700, 'left', true);
    }
  }
  if (scene.pin) {
    drawPin(c, px(scene.pin.lon, scene.pin.lat), 1.15 * u, colour, 'pin', false);
  }
}

function tick(
  c: CanvasRenderingContext2D,
  [x, y]: [number, number],
  k: number,
  stroke: string,
): void {
  c.strokeStyle = stroke;
  c.lineWidth = 2.2 * k;
  c.beginPath();
  c.moveTo(x - 3.6 * k, y + 0.2 * k);
  c.lineTo(x - k, y + 2.8 * k);
  c.lineTo(x + 3.8 * k, y - 2.8 * k);
  c.stroke();
}

/** A pin whose point is at `at`; a right one has a tick in place of the dot. */
function drawPin(
  c: CanvasRenderingContext2D,
  [x, y]: [number, number],
  k: number,
  colour: Colours,
  fill: 'pin' | 'other' | 'right-line',
  ticked: boolean,
): void {
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(-3, -9, -11, -13, -11, -22);
  c.arc(0, -22, 11, Math.PI, 0);
  c.bezierCurveTo(11, -13, 3, -9, 0, 0);
  c.closePath();
  c.fillStyle = colour[fill];
  c.strokeStyle = colour['pin-line'];
  c.lineWidth = 2;
  c.stroke();
  c.fill();
  if (ticked) {
    tick(c, [0, -22], 1.4, colour['pin-line']);
  } else {
    c.fillStyle = colour['pin-line'];
    c.beginPath();
    c.arc(0, -22, 4, 0, 7);
    c.fill();
  }
  c.restore();
}

const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();

/**
 * Whether a town is called as its country or one of its regions. On a map that asks or marks, its
 * name is never written: it may give the answer away.
 */
function givesAway(data: MapData, asked: boolean): (place: Place) => boolean {
  if (!asked) {
    return () => false;
  }
  const like = (town: string, area: string) =>
    area.includes(town) || town.includes(area.slice(0, Math.max(5, area.length - 2)));
  const regions = new Map<string, string[]>();
  for (const [id, sv, en] of data.regionNames()) {
    const country = countryOf(id)!;
    regions.set(country, [...(regions.get(country) ?? []), plain(data.name({ sv, en }))]);
  }
  return (place) => {
    const town = plain(data.name(place));
    const country = data.shape(place.country);
    return (
      (!!country && like(town, plain(data.name(country)))) ||
      (regions.get(place.country) ?? []).some((region) => like(town, region))
    );
  };
}
