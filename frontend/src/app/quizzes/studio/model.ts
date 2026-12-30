import { Ask, Design, DesignBlock } from '../../game/design/design';
import type { MapBlock, Target } from '../../map/map';
import { randomUuid } from '../../uuid';

/** The limits of a design (docs/contracts/studio.md). */
export const MAX = { beside: 3, areas: 8, blocks: 30, answers: 12, text: 300 };
export const MAX_MARKS = 100;
export const MAX_PLACE = 100;
/** Of a place that is right, in km. */
export const DISTANCE = { full: 5000, none: 20000 };
/** With fewer points than this a place has one distance: a part of a point does not exist. */
export const PARTLY_FROM = 5;
export const WORLD = { west: -180, south: -60, east: 180, north: 80 };
/** What can be drawn only with a country. */
export const WITH_COUNTRY = ['regions', 'regionNames', 'around'];

/** A block as the studio holds it: empty ones too, until the question is saved. */
export interface Block {
  id: string;
  block: 'text' | 'media' | 'map';
  text: string;
  file: string;
  width?: number;
  height?: number;
  map?: MapBlock;
  /** A picture box that came with the suggestion the question was begun from. */
  suggested?: boolean;
}

export interface StudioArea {
  id: string;
  /** Players answer here: every block in it can be picked, or a pin is put on its map. */
  answers: boolean;
  blocks: Block[];
}

export interface ClickAsk {
  do: 'click';
  id: string;
  pick: 'one' | 'many';
  /** The host has chosen `pick`: it no longer follows what is marked right. */
  touched: boolean;
  right: string[];
}

export interface PinAsk {
  do: 'pin';
  id: string;
  /** An area, or a place without its distances. */
  right: Target | null;
  /** A place's distances in km, as they are written. */
  full: string;
  none: string;
}

/** What players do. One in a question, and its kind follows from the area where they answer. */
export type StudioAsk = ClickAsk | PinAsk;

export interface Model {
  rows: StudioArea[][];
  ask: StudioAsk;
}

export function newBlock(block: Block['block'], text = ''): Block {
  const map = block === 'map' ? { map: { view: WORLD, layers: ['borders'] } } : {};
  return { id: randomUuid(), block, text, file: '', ...map };
}

export function newArea(blocks: Block[] = [], answers = false): StudioArea {
  return { id: randomUuid(), answers, blocks };
}

export function newAsk(kind: StudioAsk['do'], id: string = randomUuid()): StudioAsk {
  return kind === 'pin'
    ? { do: 'pin', id, right: null, full: '50', none: '1000' }
    : { do: 'click', id, pick: 'one', touched: false, right: [] };
}

export function emptyModel(): Model {
  return { rows: [[newArea()]], ask: newAsk('click') };
}

const holdsMap = (area: StudioArea) => area.blocks.some((block) => block.block === 'map');

/** The area whose map players put their pin on. */
export const pinArea = (model: Model) =>
  areas(model).find((area) => area.answers && holdsMap(area));

/** The map of the pin: the first of its area. */
export const pinMap = (model: Model) =>
  pinArea(model)?.blocks.find((block) => block.block === 'map');

/**
 * Players now answer in this area. With one thing to answer, a map's area is the only one, and a
 * click ends the pin. Then the ask gets the kind that fits.
 */
export function answerIn(model: Model, id: string): void {
  const area = areas(model).find((other) => other.id === id)!;
  area.answers = true;
  for (const other of areas(model)) {
    if (other !== area && (holdsMap(area) || holdsMap(other))) {
      other.answers = false;
    }
  }
  settle(model);
}

/** Gives the ask the kind of the area that answers; without one, what was chosen is kept. */
export function settle(model: Model): void {
  if (areas(model).some((area) => area.answers)) {
    const kind = pinArea(model) ? 'pin' : 'click';
    if (kind !== model.ask.do) {
      model.ask = newAsk(kind, model.ask.id);
    }
  }
}

/** Whether the studio can show everything in the design, so that saving drops nothing unseen. */
export function canOpen({ rows, asks }: Design): boolean {
  const all = rows.flat();
  const found = new Map(all.flatMap((area) => area.blocks).map((block) => [block.id, block]));
  if (asks.length !== 1 || [...found.values()].some((block) => !KNOWN.includes(block.block))) {
    return false;
  }
  const [ask] = asks;
  if (ask.do === 'click') {
    return ask.blocks.every((id) => found.get(id)?.block !== 'map');
  }
  const first = all
    .find((area) => area.blocks.some((block) => ask.blocks.includes(block.id)))
    ?.blocks.find((block) => block.block === 'map');
  return ask.do === 'pin' && ask.blocks.length === 1 && first?.id === ask.blocks[0];
}

const KNOWN = ['text', 'media', 'map'];

/**
 * A stored design to change or, with `copy`, a type's to start from: with ids of its own, and its
 * picture boxes remembered. `text` gives what a block of a built-in type says.
 */
export function fromDesign(
  design: Design,
  { copy = false, text = (block: DesignBlock) => block.text ?? '' } = {},
): Model {
  const ask = design.asks[0];
  const ids = new Map<string, string>();
  const id = (old: string) => {
    const kept = copy ? randomUuid() : old;
    ids.set(old, kept);
    return kept;
  };
  const rows = design.rows.map((row) =>
    row.map((area) => ({
      id: id(area.id),
      answers: area.blocks.some((block) => ask.blocks.includes(block.id)),
      blocks: area.blocks.map((block): Block => ({
        id: id(block.id),
        block: block.block as Block['block'],
        text: block.block === 'text' ? text(block) : '',
        file: block.file ?? '',
        width: block.width,
        height: block.height,
        ...(block.block === 'map' ? { map: mapOf(block) } : {}),
        ...(copy && block.block === 'media' ? { suggested: true } : {}),
      })),
    })),
  );
  return { rows, ask: askOf(ask, copy, (old) => ids.get(old)!) };
}

const mapOf = ({ view, country, layers, marks }: DesignBlock): MapBlock => ({
  view: view ?? WORLD,
  ...(country ? { country } : {}),
  layers: layers ?? [],
  ...(marks ? { marks } : {}),
});

function askOf(ask: Ask, copy: boolean, idOf: (old: string) => string): StudioAsk {
  const id = copy ? randomUuid() : ask.id;
  if (ask.do === 'pin') {
    const made = newAsk('pin', id) as PinAsk;
    const right = ask.right as Target | undefined;
    if (!right || 'area' in right) {
      return { ...made, right: right ?? null };
    }
    const { full, none, ...place } = right;
    return { ...made, right: place, full: String(full), none: String(none) };
  }
  const right = ((ask.right ?? []) as string[]).map(idOf);
  return {
    do: 'click',
    id,
    pick: ask.pick ?? 'one',
    // A stored choice is the host's, and so is a type's "several": marking must not change it.
    touched: ask.pick === 'many' || (!copy && right.length > 0),
    right,
  };
}

export const areas = (model: Model) => model.rows.flat();
export const blocks = (model: Model) => areas(model).flatMap((area) => area.blocks);
export const full = (block: Block) =>
  block.block === 'map' || (block.block === 'text' ? block.text.trim() : block.file) !== '';
/** Players pick among the blocks of this area. */
export const picksIn = (area: StudioArea) => area.answers && !holdsMap(area);
/** The blocks to pick among, in the order of their letters. */
export const clicks = (model: Model) =>
  areas(model)
    .filter(picksIn)
    .flatMap((area) => area.blocks);
/** The answers there are, and those of them that are right. */
export const answers = (model: Model) => clicks(model).filter(full);
export const right = (model: Model) => {
  const { ask } = model;
  return ask.do === 'click'
    ? answers(model)
        .filter((block) => ask.right.includes(block.id))
        .map((block) => block.id)
    : [];
};

const distance = (text: string, min: number, max: number) => {
  const km = text.trim() === '' ? NaN : Number(text.replace(',', '.'));
  return km >= min && km <= max ? km : null;
};

/** What is right on the map as it is saved, or null while it cannot be. */
export function pinRight({ right, full, none }: PinAsk, points: number): Target | null {
  if (!right || 'area' in right) {
    return right;
  }
  const near = distance(full, 1, DISTANCE.full);
  const far =
    points > 0 && points < PARTLY_FROM ? near : distance(none, near ?? 1, DISTANCE.none);
  const name = right.name?.trim();
  return name && near !== null && far !== null
    ? { lat: right.lat, lon: right.lon, name, full: near, none: far }
    : null;
}

/** The key of what is left to do before the question can be saved, or null. */
export function todo(model: Model, points: number): string | null {
  if (!areas(model).some((area) => area.answers)) {
    return 'studio.todo.area';
  }
  const { ask } = model;
  if (ask.do === 'pin') {
    if (!ask.right) {
      return 'studio.todo.pin';
    }
    if ('lat' in ask.right && !ask.right.name?.trim()) {
      return 'studio.todo.placeName';
    }
    return pinRight(ask, points) ? null : 'studio.todo.distances';
  }
  const given = answers(model).length;
  if (given < 2) {
    return clicks(model).some((block) => block.block === 'media')
      ? 'studio.todo.pictures'
      : 'studio.todo.answers';
  }
  if (given > MAX.answers) {
    return 'studio.todo.tooMany';
  }
  return right(model).length ? null : 'studio.todo.right';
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
  const { ask } = model;
  const map = pinMap(model);
  return {
    rows,
    asks: [
      ask.do === 'pin' && map
        ? { id: ask.id, do: 'pin', blocks: [map.id] }
        : {
            id: ask.id,
            do: 'click',
            blocks: clicks(model)
              .filter(keep)
              .map((block) => block.id),
            pick: ask.do === 'click' ? ask.pick : 'one',
          },
    ],
  };
}

/** A map as it is saved: what needs a country goes without one. */
export function mapBlock({ view, country, layers, marks }: MapBlock): MapBlock {
  return {
    view,
    ...(country ? { country } : {}),
    layers: country ? layers : layers.filter((layer) => !WITH_COUNTRY.includes(layer)),
    ...(marks?.length ? { marks } : {}),
  };
}

function stored({ id, block, text, file, map }: Block): DesignBlock {
  if (block === 'map') {
    return { id, block, ...mapBlock(map!) };
  }
  return block === 'text' ? { id, block, text: text.trim() } : { id, block, file };
}

/** The question as it is saved: the server adds the sizes of pictures itself. */
export function questionDesign(model: Model, points: number): Design {
  const made = design(model, full, stored);
  const [ask] = made.asks;
  ask.right = model.ask.do === 'pin' ? (pinRight(model.ask, points) ?? undefined) : right(model);
  return made;
}

/** Everything, also what is still empty, for the preview. */
export function previewDesign(model: Model): Design {
  const made = design(
    model,
    () => true,
    (block) => {
      const { id, text, file, width, height } = block;
      if (block.block === 'map') {
        return stored(block);
      }
      if (block.block === 'text') {
        return text.trim()
          ? { id, block: 'text', text: text.trim() }
          : { id, block: 'text' };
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
 * What belongs to a layout: a map, and an empty picture box too, if the suggestion had it. Never
 * what is marked or right.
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
    return block.block === 'text' && ticked.has(id)
      ? { id, block: 'text', text: text.trim() }
      : { id, block: block.block };
  });
}

/**
 * The same for two layouts that are equal, as the server judges it, but without looking at texts:
 * neighbours in an area of the same kind, both answers or both not, count as one.
 */
export function shape({ rows, asks }: Design): string {
  const picked = new Set(asks[0]?.blocks);
  return JSON.stringify([
    rows.map((row) =>
      row.map((area) =>
        area.blocks
          .map(
            (block) =>
              block.block +
              (picked.has(block.id) ? '*' : '') +
              // A map's settings are part of the layout: two such maps are not one.
              (block.block === 'map'
                ? JSON.stringify([block.view, block.country, [...(block.layers ?? [])].sort()])
                : ''),
          )
          .filter((kind, i, all) => kind !== all[i - 1]),
      ),
    ),
    asks[0]?.do,
    asks[0]?.pick,
  ]);
}

export interface ShapePart {
  key: 'text' | 'picture' | 'map' | 'answer' | 'pictureAnswer';
  count: number;
}

/** What a layout holds, for the name it is suggested to have. */
export function shapeParts({ rows, asks }: Design): ShapePart[] {
  const picked = new Set(asks[0]?.blocks);
  const all = rows.flat().flatMap((area) => area.blocks);
  const chosen = all.filter((block) => picked.has(block.id) && block.block !== 'map');
  const shown = all.filter((block) => !picked.has(block.id));
  const pictures = chosen.length > 0 && chosen.every((block) => block.block === 'media');
  const parts: ShapePart[] = [
    { key: 'text', count: shown.filter((block) => block.block === 'text').length },
    { key: 'picture', count: shown.filter((block) => block.block === 'media').length },
    { key: 'map', count: all.filter((block) => block.block === 'map').length },
    { key: pictures ? 'pictureAnswer' : 'answer', count: chosen.length },
  ];
  return parts.filter((part) => part.count > 0);
}
