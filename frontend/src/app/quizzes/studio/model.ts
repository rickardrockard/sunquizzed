import { Ask, Design, DesignBlock, DesignSolution, TypedRight } from '../../game/design/design';
import { numberOf } from '../../game/design/values';
import { MapBlock, Target, markId } from '../../map/map';
import { randomUuid } from '../../uuid';

/** The limits of a design (docs/contracts/studio.md). */
export const MAX = { beside: 3, areas: 8, blocks: 30, answers: 12, text: 300 };
export const MAX_ASKS = 4;
export const MAX_PARTS = 250;
/** Of a field: what is right, its unit, and an own list. */
export const MAX_FIELD = { right: 20, unit: 20, list: 500, entry: 100, number: 1e12 };
export const MAX_MARKS = 100;
export const MAX_PLACE = 100;
/** Of a place that is right, in km. */
export const DISTANCE = { full: 5000, none: 20000 };
/** With fewer points than this a place has one distance: a part of a point does not exist. */
export const PARTLY_FROM = 5;
export const WORLD = { west: -180, south: -60, east: 180, north: 80 };
/** What can be drawn only with a country. */
export const WITH_COUNTRY = ['regions', 'regionNames', 'around'];

/** A whole group of marks, such as the countries of a continent. */
export interface MapSet {
  what: 'countries' | 'capitals' | 'regions';
  of: string;
  islands?: boolean;
  except?: string[];
}

export type MapSettings = MapBlock & { set?: MapSet };
type StoredBlock = DesignBlock & { set?: MapSet; step?: number; layerSteps?: unknown };

/** The marks of a map, with those that its set stands for. */
export type Expand = (map: MapSettings) => Target[];

/** What players do on a map, if they answer in its area. */
export interface MapAsk {
  id: string;
  do: 'pin' | 'name';
  /** For a pin: an area, or a place without its distances. */
  right: Target | null;
  /** A place's distances in km, as they are written. */
  full: string;
  none: string;
}

/** A field to type in, which is always answered. */
export interface Field {
  ask: string;
  how: 'text' | 'number' | 'list';
  /** `countries`, `places`, `regions/<country id>` or `own`. */
  list: string;
  /** An own list, and a plain field's right answers: one on each line. */
  own: string;
  texts: string;
  value: string;
  unit: string;
  /** Left out while the studio's suggestion holds. */
  full?: string;
  none?: string;
  items: string[];
}

/** A block as the studio holds it: empty ones too, until the question is saved. */
export interface Block {
  id: string;
  block: 'text' | 'media' | 'map' | 'field';
  text: string;
  file: string;
  width?: number;
  height?: number;
  map?: MapSettings;
  ask?: MapAsk;
  field?: Field;
  /** A picture box that came with the suggestion the question was begun from. */
  suggested?: boolean;
}

export interface StudioArea {
  id: string;
  /** Players answer here: every block in it can be picked, or its map is answered on. */
  answers: boolean;
  blocks: Block[];
}

export interface ClickAsk {
  id: string;
  pick: 'one' | 'many';
  /** The host has chosen `pick`: it no longer follows what is marked right. */
  touched: boolean;
  right: string[];
}

export interface Model {
  rows: StudioArea[][];
  /** Picking among the blocks of the areas where players answer: one ask for all of them. */
  click: ClickAsk;
}

export function newMapAsk(id: string = randomUuid()): MapAsk {
  return { id, do: 'pin', right: null, full: '50', none: '1000' };
}

export function newField(ask: string = randomUuid()): Field {
  return {
    ask,
    how: 'text',
    list: 'countries',
    own: '',
    texts: '',
    value: '',
    unit: '',
    items: [],
  };
}

export function newBlock(block: Block['block'], text = ''): Block {
  const more =
    block === 'map'
      ? { map: { view: WORLD, layers: ['borders'] }, ask: newMapAsk() }
      : block === 'field'
        ? { field: newField() }
        : {};
  return { id: randomUuid(), block, text, file: '', ...more };
}

export function newArea(blocks: Block[] = [], answers = false): StudioArea {
  return { id: randomUuid(), answers, blocks };
}

const newClick = (id: string = randomUuid()): ClickAsk => ({
  id,
  pick: 'one',
  touched: false,
  right: [],
});

export function emptyModel(): Model {
  return { rows: [[newArea()]], click: newClick() };
}

const holdsMap = (area: StudioArea) => area.blocks.some((block) => block.block === 'map');

const firstMap = (area: StudioArea) => area.blocks.find((block) => block.block === 'map');

export const areas = (model: Model) => model.rows.flat();
export const blocks = (model: Model) => areas(model).flatMap((area) => area.blocks);
export const full = (block: Block) =>
  block.block === 'map' ||
  block.block === 'field' ||
  (block.block === 'text' ? block.text.trim() : block.file) !== '';
/** Players pick among the blocks of this area. */
export const picksIn = (area: StudioArea) => area.answers && !holdsMap(area);
/** The maps that are answered on: the first of each area where players answer. */
export const askedMaps = (model: Model) =>
  areas(model).flatMap((area) => (area.answers ? (firstMap(area) ?? []) : []));
export const fields = (model: Model) => blocks(model).filter((block) => block.block === 'field');
/** The blocks to pick among, in the order of their letters. */
export const clicks = (model: Model) =>
  areas(model)
    .filter(picksIn)
    .flatMap((area) => area.blocks)
    .filter((block) => block.block !== 'field');
/** Whether there is picking to do: an area with only a field has none. */
export const picking = (model: Model) =>
  areas(model).some((area) => picksIn(area) && !area.blocks.some((b) => b.block === 'field')) ||
  clicks(model).length > 0;
/** The answers there are, and those of them that are right. */
export const answers = (model: Model) => clicks(model).filter(full);
export const right = (model: Model) =>
  answers(model)
    .filter((block) => model.click.right.includes(block.id))
    .map((block) => block.id);

/** How many things are judged by themselves. */
export const parts = (model: Model, expand: Expand) =>
  (picking(model) ? 1 : 0) +
  askedMaps(model).reduce(
    (sum, { map, ask }) => sum + (ask!.do === 'name' ? expand(map!).length : 1),
    0,
  ) +
  fields(model).length;

/** Blocks that are gone, or no longer picked among, are no longer right. */
export function removeFrom(model: Model, gone: Block[]): void {
  model.click.right = model.click.right.filter((id) => !gone.some((block) => block.id === id));
}

/** The kinds of blocks that the studio can show. */
const KNOWN = ['text', 'media', 'map', 'field'];

/** Whether the studio can show everything in the design, so that saving drops nothing unseen. */
export function canOpen({ rows, asks }: Design): boolean {
  const all = rows.flat();
  const found = new Map(
    all.flatMap((area) => area.blocks as StoredBlock[]).map((block) => [block.id, block]),
  );
  const unknown = [...found.values()].some(
    (block) => !KNOWN.includes(block.block) || block.step || block.layerSteps,
  );
  const asked = new Set(asks.flatMap((ask) => ask.blocks));
  if (unknown || asks.filter((ask) => ask.do === 'click').length > 1) {
    return false;
  }
  if ([...found.values()].some((block) => block.block === 'field' && !asked.has(block.id))) {
    return false;
  }
  return asks.every((ask) => {
    const [first] = ask.blocks;
    if (ask.do === 'click') {
      return ask.blocks.every((id) => !['map', 'field'].includes(found.get(id)?.block ?? 'map'));
    }
    if (ask.do === 'type') {
      return ask.blocks.length === 1 && found.get(first)?.block === 'field';
    }
    const area = all.find((area) => area.blocks.some((block) => block.id === first));
    return (
      (ask.do === 'pin' || ask.do === 'name') &&
      ask.blocks.length === 1 &&
      area?.blocks.find((block) => block.block === 'map')?.id === first
    );
  });
}

/**
 * A stored design to change or, with `copy`, a type's or a ready-made one to start from: with ids
 * of its own, and its picture boxes remembered. `text` gives what a block of a built-in type says.
 */
export function fromDesign(
  design: Design,
  { copy = false, text = (block: DesignBlock) => block.text ?? '' } = {},
): Model {
  const ids = new Map<string, string>();
  const id = (old: string) => {
    const kept = copy ? randomUuid() : old;
    ids.set(old, kept);
    return kept;
  };
  const askOf = (block: string) => design.asks.find((ask) => ask.blocks.includes(block));
  const askId = (ask: Ask | undefined) => (ask && !copy ? ask.id : randomUuid());
  const rows = design.rows.map((row) =>
    row.map((area) => ({
      id: id(area.id),
      // A field is answered wherever it is: it makes no answers of its neighbours.
      answers: area.blocks.some((block) => askOf(block.id) && askOf(block.id)!.do !== 'type'),
      blocks: (area.blocks as StoredBlock[]).map((block): Block => {
        const ask = askOf(block.id);
        return {
          id: id(block.id),
          block: block.block as Block['block'],
          text: block.block === 'text' ? text(block) : '',
          file: block.file ?? '',
          width: block.width,
          height: block.height,
          ...(block.block === 'map' ? { map: mapOf(block), ask: mapAskOf(ask, askId(ask)) } : {}),
          ...(block.block === 'field' ? { field: fieldOf(block, ask, askId(ask)) } : {}),
          ...(copy && block.block === 'media' ? { suggested: true } : {}),
        };
      }),
    })),
  );
  const click = design.asks.find((ask) => ask.do === 'click');
  if (!click) {
    return { rows, click: newClick() };
  }
  const right = ((click.right ?? []) as string[]).map((old) => ids.get(old)!);
  return {
    rows,
    click: {
      id: askId(click),
      pick: click.pick ?? 'one',
      // A stored choice is the host's, and so is a type's "several": marking must not change it.
      touched: click.pick === 'many' || (!copy && right.length > 0),
      right,
    },
  };
}

const mapOf = ({ view, country, layers, marks, set }: StoredBlock): MapSettings => ({
  view: view ?? WORLD,
  ...(country ? { country } : {}),
  layers: layers ?? [],
  ...(marks ? { marks } : {}),
  ...(set ? { set } : {}),
});

function mapAskOf(ask: Ask | undefined, id: string): MapAsk {
  const made = newMapAsk(id);
  if (ask?.do === 'name') {
    return { ...made, do: 'name' };
  }
  const right = ask?.right as Target | undefined;
  if (!right || 'area' in right) {
    return { ...made, right: right ?? null };
  }
  const { full, none, ...place } = right;
  return { ...made, right: place, full: String(full), none: String(none) };
}

function fieldOf(block: DesignBlock, ask: Ask | undefined, id: string): Field {
  const right = (ask?.right ?? {}) as TypedRight;
  const { list, number, unit } = block;
  const written = (value: number | undefined) => (value === undefined ? undefined : String(value));
  return {
    ...newField(id),
    how: number ? 'number' : list ? 'list' : 'text',
    list: Array.isArray(list) ? 'own' : (list ?? 'countries'),
    own: Array.isArray(list) ? list.join('\n') : '',
    texts: right.texts?.join('\n') ?? '',
    value: written(right.value) ?? '',
    unit: unit ?? '',
    full: written(right.full),
    none: written(right.none),
    items: right.items ?? [],
  };
}

/** The lines of a text that say something, each once. */
export const lines = (text: string) => [
  ...new Set(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line),
  ),
];

/** The nearest of 1, 2, 5, 10 and so on. */
function nice(value: number): number {
  const step = 10 ** Math.floor(Math.log10(value));
  const times = value / step;
  return (times < 1.5 ? 1 : times < 3.5 ? 2 : times < 7.5 ? 5 : 10) * step;
}

/** A number field's distances as they are shown: the host's, or good ones. */
export function limits({ value, full, none }: Field) {
  const right = numberOf(value);
  return {
    full: full ?? '0',
    none: none ?? String(right ? Math.max(1, nice(Math.abs(right) * 0.5)) : 1),
  };
}

/**
 * A number as typed, without what English puts between the thousands: "8,849" is 8849 there. In
 * Swedish the comma is the decimal sign, and stays.
 */
export const ungrouped = (text: string, language: string | null) =>
  language === 'sv' || !/^\s*[-−]?[1-9]\d*(,\d{3})+(\.\d*)?\s*$/.test(text)
    ? text
    : text.replaceAll(',', '');

const distance = (text: string, min: number, max: number) => {
  const km = text.trim() === '' ? NaN : Number(text.replace(',', '.'));
  return km >= min && km <= max ? km : null;
};

/** What is right on the map as it is saved, or null while it cannot be. */
export function pinRight({ right, full, none }: MapAsk, points: number): Target | null {
  if (!right || 'area' in right) {
    return right;
  }
  const near = distance(full, 1, DISTANCE.full);
  const far = points > 0 && points < PARTLY_FROM ? near : distance(none, near ?? 1, DISTANCE.none);
  const name = right.name?.trim();
  return name && near !== null && far !== null
    ? { lat: right.lat, lon: right.lon, name, full: near, none: far }
    : null;
}

/** What a number field counts as right, or null while it cannot be told. */
export function numberRight(field: Field, points: number): TypedRight | null {
  const shown = limits(field);
  const value = numberOf(field.value);
  const near = numberOf(shown.full);
  const far = points > 0 && points < PARTLY_FROM ? near : numberOf(shown.none);
  return value !== null && near !== null && near >= 0 && far !== null && far >= near
    ? { value, full: near, none: far }
    : null;
}

/** What is right in a field, as far as it is written. */
function typedRight(field: Field, points: number): TypedRight | null {
  if (field.how === 'number') {
    return numberRight(field, points);
  }
  if (field.how === 'list') {
    const own = lines(field.own);
    const items =
      field.list === 'own' ? field.items.filter((item) => own.includes(item)) : field.items;
    return items.length ? { items } : null;
  }
  const texts = lines(field.texts);
  return texts.length ? { texts } : null;
}

function fieldTodo(field: Field, points: number): string | null {
  if (field.how === 'number') {
    if (numberOf(field.value) === null) {
      return 'studio.todo.value';
    }
    return numberRight(field, points) ? null : 'studio.todo.numberDistances';
  }
  if (field.how === 'text') {
    const texts = lines(field.texts);
    return texts.length && texts.length <= MAX_FIELD.right ? null : 'studio.todo.texts';
  }
  if (field.list === 'own') {
    const own = lines(field.own);
    if (
      own.length < 2 ||
      own.length > MAX_FIELD.list ||
      own.some((entry) => entry.length > MAX_FIELD.entry)
    ) {
      return 'studio.todo.own';
    }
  }
  return typedRight(field, points) ? null : 'studio.todo.items';
}

/** The key of what is left to do before the question can be saved, or null. */
export function todo(model: Model, points: number, expand: Expand): string | null {
  const picks = picking(model);
  const maps = askedMaps(model);
  const typed = fields(model);
  const asks = (picks ? 1 : 0) + maps.length + typed.length;
  if (!asks) {
    return 'studio.todo.area';
  }
  if (asks > MAX_ASKS) {
    return 'studio.todo.asks';
  }
  if (picks) {
    const given = answers(model).length;
    if (given < 2) {
      return clicks(model).some((block) => block.block === 'media')
        ? 'studio.todo.pictures'
        : 'studio.todo.answers';
    }
    if (given > MAX.answers) {
      return 'studio.todo.tooMany';
    }
    if (!right(model).length) {
      return 'studio.todo.right';
    }
  }
  for (const { map, ask } of maps) {
    if (ask!.do === 'name') {
      const marks = expand(map!);
      if (!marks.length) {
        return 'studio.todo.marks';
      }
      if (marks.some((mark) => !('area' in mark) && !mark.place)) {
        return 'studio.todo.markPlace';
      }
    } else if (!ask!.right) {
      return 'studio.todo.pin';
    } else if ('lat' in ask!.right && !ask!.right.name?.trim()) {
      return 'studio.todo.placeName';
    } else if (!pinRight(ask!, points)) {
      return 'studio.todo.distances';
    }
  }
  for (const { field } of typed) {
    const left = fieldTodo(field!, points);
    if (left) {
      return left;
    }
  }
  return parts(model, expand) > MAX_PARTS ? 'studio.todo.parts' : null;
}

/** The model as a design, with the blocks that `keep` says; areas without any are left out. */
function design(
  model: Model,
  keep: (block: Block) => boolean,
  write: (block: Block) => DesignBlock,
): Design {
  const rows = model.rows
    .map((row) =>
      row
        .map((area) => ({ id: area.id, blocks: area.blocks.filter(keep).map(write) }))
        .filter((area) => area.blocks.length),
    )
    .filter((row) => row.length);
  const picked = picking(model)
    ? clicks(model)
        .filter(keep)
        .map((block) => block.id)
    : [];
  const maps = new Set(askedMaps(model).map((block) => block.id));
  const asks: Ask[] = [];
  // In the order of the blocks, with all that is picked in one.
  for (const block of blocks(model)) {
    if (maps.has(block.id)) {
      asks.push({ id: block.ask!.id, do: block.ask!.do, blocks: [block.id] });
    } else if (block.block === 'field') {
      asks.push({ id: block.field!.ask, do: 'type', blocks: [block.id] });
    } else if (block.id === picked[0]) {
      asks.push({ id: model.click.id, do: 'click', blocks: picked, pick: model.click.pick });
    }
  }
  // While there is nothing to pick yet, so that there is always one.
  if (!asks.length) {
    asks.push({ id: model.click.id, do: 'click', blocks: picked, pick: model.click.pick });
  }
  return { rows, asks };
}

/** A map as it is saved: what needs a country goes without one. */
export function mapBlock({ view, country, layers, marks, set }: MapSettings): MapSettings {
  return {
    view,
    ...(country ? { country } : {}),
    layers: country ? layers : layers.filter((layer) => !WITH_COUNTRY.includes(layer)),
    ...(marks?.length ? { marks } : {}),
    ...(set ? { set } : {}),
  };
}

/** A field as it is saved, or as a layout holds it. */
function fieldBlock(id: string, { how, list, own, unit }: Field): DesignBlock {
  return {
    id,
    block: 'field',
    ...(how === 'number' ? { number: true, ...(unit.trim() ? { unit: unit.trim() } : {}) } : {}),
    ...(how === 'list' ? { list: list === 'own' ? lines(own) : list } : {}),
  };
}

function stored({ id, block, text, file, map, field }: Block): DesignBlock {
  if (block === 'map') {
    return { id, block, ...mapBlock(map!) };
  }
  if (block === 'field') {
    return fieldBlock(id, field!);
  }
  return block === 'text' ? { id, block, text: text.trim() } : { id, block, file };
}

/** What is right, by the id of each ask: for a name on the map the ids of the marks. */
export function solutionOf(model: Model, points: number, expand: Expand): DesignSolution {
  const solution: DesignSolution = {};
  if (right(model).length) {
    solution[model.click.id] = right(model);
  }
  for (const { map, ask } of askedMaps(model)) {
    if (ask!.do === 'name') {
      solution[ask!.id] = expand(map!).map(markId);
    } else {
      const target = pinRight(ask!, points);
      if (target) {
        solution[ask!.id] = target;
      }
    }
  }
  for (const { field } of fields(model)) {
    const typed = typedRight(field!, points);
    if (typed) {
      solution[field!.ask] = typed;
    }
  }
  return solution;
}

/** The question as it is saved: the server adds the sizes of pictures itself. */
export function questionDesign(
  model: Model,
  points: number,
  minus: { wrong: number; missed: number },
  expand: Expand,
): Design {
  const made = design(model, full, stored);
  const solution = solutionOf(model, points, expand);
  for (const ask of made.asks) {
    if (ask.do !== 'name') {
      ask.right = solution[ask.id] ?? (ask.do === 'click' ? [] : undefined);
    }
  }
  if (parts(model, expand) > 1 && (minus.wrong || minus.missed)) {
    made.minus = minus;
  }
  return made;
}

/** Everything, also what is still empty, for the preview, with the marks that sets stand for. */
export function previewDesign(model: Model, expand: Expand): Design {
  const made = design(
    model,
    () => true,
    (block) => {
      const { id, text, file, width, height } = block;
      if (block.block === 'map') {
        const marks = expand(block.map!);
        return stored({ ...block, map: { ...block.map!, marks, set: undefined } });
      }
      if (block.block === 'field') {
        return stored(block);
      }
      if (block.block === 'text') {
        return text.trim() ? { id, block: 'text', text: text.trim() } : { id, block: 'text' };
      }
      return file ? { id, block: 'media', file, width, height } : { id, block: 'media' };
    },
  );
  // Also areas without a block are seen while the question is made.
  made.rows = model.rows.map((row) =>
    row.map(
      (area) =>
        made.rows.flat().find((other) => other.id === area.id) ?? { id: area.id, blocks: [] },
    ),
  );
  return made;
}

/**
 * What belongs to a layout: a map, a field, and an empty picture box too, if the suggestion had it.
 * Never what is marked or right.
 */
const inLayout = (block: Block) => full(block) || (block.block === 'media' && !!block.suggested);

/** The layout to share: no pictures, nothing that says what is right, and only the ticked texts. */
export function typeDesign(model: Model, ticked: ReadonlySet<string>): Design {
  return design(model, inLayout, (block) => {
    const { id, text } = block;
    if (block.block === 'map') {
      const { view, country, layers } = mapBlock(block.map!);
      return { id, block: 'map', view, ...(country ? { country } : {}), layers };
    }
    if (block.block === 'field') {
      const made = fieldBlock(id, block.field!);
      // An own list may tell what the question is about: only when ticked.
      return Array.isArray(made.list) && !ticked.has(id) ? { id, block: 'field' } : made;
    }
    return block.block === 'text' && ticked.has(id)
      ? { id, block: 'text', text: text.trim() }
      : { id, block: block.block };
  });
}

/**
 * The same for two layouts that are equal, as the server judges it, but without looking at texts:
 * neighbours in an area of the same kind, asked the same way, count as one.
 */
export function shape({ rows, asks }: Design): string {
  const asked = (id: string) => asks.find((ask) => ask.blocks.includes(id));
  return JSON.stringify(
    rows.map((row) =>
      row.map((area) =>
        area.blocks
          .map((block) => {
            const ask = asked(block.id);
            // A map's and a field's settings are part of the layout: two such are not one.
            const settings =
              block.block === 'map'
                ? [block.view, block.country, [...(block.layers ?? [])].sort()]
                : block.block === 'field'
                  ? [block.number, block.unit, block.list]
                  : null;
            return JSON.stringify([block.block, ask?.do, ask?.pick, settings]);
          })
          .filter((kind, i, all) => kind !== all[i - 1]),
      ),
    ),
  );
}

export interface ShapePart {
  key: 'text' | 'picture' | 'map' | 'field' | 'answer' | 'pictureAnswer';
  count: number;
}

/** What a layout holds, for the name it is suggested to have. */
export function shapeParts({ rows, asks }: Design): ShapePart[] {
  const picked = new Set(asks.find((ask) => ask.do === 'click')?.blocks);
  const all = rows.flat().flatMap((area) => area.blocks);
  const chosen = all.filter((block) => picked.has(block.id));
  const shown = all.filter((block) => !picked.has(block.id));
  const pictures = chosen.length > 0 && chosen.every((block) => block.block === 'media');
  const parts: ShapePart[] = [
    { key: 'text', count: shown.filter((block) => block.block === 'text').length },
    { key: 'picture', count: shown.filter((block) => block.block === 'media').length },
    { key: 'map', count: all.filter((block) => block.block === 'map').length },
    { key: 'field', count: all.filter((block) => block.block === 'field').length },
    { key: pictures ? 'pictureAnswer' : 'answer', count: chosen.length },
  ];
  return parts.filter((part) => part.count > 0);
}
