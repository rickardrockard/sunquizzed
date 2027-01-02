import { Ask, Design, DesignBlock, DesignSolution, TypedRight } from '../../game/design/design';
import { groupsOf } from '../../game/design/parts';
import { numberOf } from '../../game/design/values';
import { MapBlock, Target, markId } from '../../map/map';
import { randomUuid } from '../../uuid';
import { clueTodo, stepPointsOf, stepsOf, withClues } from './clues';
import { pointsTodo, withPoints, worthAt } from './points';
import { SHORTEST, formatTime, parseTime } from './times';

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
export const MAX_THINGS = 12;
export const MAX_SCALE = { word: 40, unit: 20 };
/** With fewer points than this a place has one distance: a part of a point does not exist. */
export const PARTLY_FROM = 5;
export const WORLD = { west: -180, south: -60, east: 180, north: 80 };
/** What can be drawn only with a country. */
export const WITH_COUNTRY = ['regions', 'regionNames', 'around'];
/** How many sounds and videos a question holds, and how many parts each is played in. */
export const MAX_PLAYABLE = 3;
export const MAX_PLAYED_PARTS = 12;

/** A whole group of marks, such as the countries of a continent. */
export interface MapSet {
  what: 'countries' | 'capitals' | 'regions';
  of: string;
  islands?: boolean;
  except?: string[];
}

export type MapSettings = MapBlock & {
  set?: MapSet;
  /** The layers that are clues, each with its step. */
  layerSteps?: Record<string, number>;
};
type StoredBlock = DesignBlock & { set?: MapSet };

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

/** A scale that the texts and pictures of its area are placed on. */
export interface Scale {
  ask: string;
  /** Between two words instead of two numbers: then only the order counts. */
  words: boolean;
  /** The numbers are years; one before Christ is written with a minus. */
  years: boolean;
  /** The ends as they are drawn: `min` first, which may be the larger number. */
  min: string;
  max: string;
  unit: string;
  low: string;
  high: string;
  growing: boolean;
  rule: 'near' | 'order';
  /** Left out while the studio's suggestion holds. */
  full?: string;
  none?: string;
}

/** What players do with the things of an area: each pairs with a block, or goes in an area. */
export interface Drag {
  ask: string;
  kind: 'pairs' | 'sort';
}

/** A part of a sound or video, with its times as written. */
export interface WrittenPart {
  from: string;
  to: string;
  /** With clues: the step it comes at, if later than the block's. */
  step?: number;
}

/** A block as the studio holds it: empty ones too, until the question is saved. */
export interface Block {
  id: string;
  block: 'text' | 'media' | 'map' | 'field' | 'scale';
  text: string;
  file: string;
  width?: number;
  height?: number;
  map?: MapSettings;
  ask?: MapAsk;
  field?: Field;
  scale?: Scale;
  /** Where a thing belongs on the scale of its area, as written. */
  value?: string;
  /** Where a thing that is dragged belongs: the id of a block, or of an area. */
  to?: string;
  /**
   * With clues that replace each other: there all the time. False once it is not to be; not yet
   * chosen where left out.
   */
  stays?: boolean;
  /** With clues: the step a text or a picture comes at. */
  step?: number;
  /** Of a media block that holds a sound, a video or a flag, or is kept for one. */
  kind?: 'sound' | 'video' | 'flag';
  /** The parts that are played; without any, all of the file. */
  parts?: WrittenPart[];
  /** A picture box that came with the suggestion the question was begun from. */
  suggested?: boolean;
}

export interface StudioArea {
  id: string;
  /** Players answer here: every block in it can be picked, or its map is answered on. */
  answers: boolean;
  /** The id of the ask that picking here is part of: areas with the same one are one group. */
  group: string;
  /** The group it had before it was joined to another, to go back to. */
  own?: string;
  /** Its things are dragged, and not picked. */
  drag?: Drag;
  blocks: Block[];
}

export interface PickSettings {
  pick: 'one' | 'many';
  /** The host has chosen `pick`: it no longer follows what is marked right. */
  touched: boolean;
}

/** What is picked among together: one ask, over the blocks of one area or more. */
export interface Group extends PickSettings {
  id: string;
  areas: StudioArea[];
  /** In the order of their letters. */
  blocks: Block[];
}

export interface Model {
  /** An info page: it asks nothing, and no area of it is answered in. */
  page?: boolean;
  rows: StudioArea[][];
  /** The blocks that are marked right, of all groups. */
  right: string[];
  /** One or several answers, by group; a group without is one that picks one. */
  picks: Record<string, PickSettings>;
  /** Texts, pictures and layers of maps come in steps, for fewer and fewer points. */
  clues?: boolean;
  /** With clues: a new one takes the place of the one before. */
  replace?: boolean;
  /** The points that the host has written for a step, by the step from 2. */
  cluePoints?: Record<number, string>;
  /** Points of their own, if chosen: by ask, or by the number right. */
  scoring?: 'asks' | 'count';
  /** What the host has written for a right part of each ask, by its id. */
  askPoints?: Record<string, string>;
  /** What the host has written for 1 right, 2 right and so on; missing ones follow. */
  countPoints?: string[];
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

export function newScale(ask: string = randomUuid()): Scale {
  return {
    ask,
    words: false,
    years: false,
    min: '0',
    max: '100',
    unit: '',
    low: '',
    high: '',
    growing: false,
    rule: 'near',
  };
}

export function newBlock(block: Block['block'], text = ''): Block {
  const more =
    block === 'map'
      ? { map: { view: WORLD, layers: ['borders'] }, ask: newMapAsk() }
      : block === 'field'
        ? { field: newField() }
        : block === 'scale'
          ? { scale: newScale() }
          : {};
  return { id: randomUuid(), block, text, file: '', ...more };
}

export function newArea(blocks: Block[] = [], answers = false): StudioArea {
  return { id: randomUuid(), answers, group: randomUuid(), blocks };
}

export function emptyModel(): Model {
  return { rows: [[newArea()]], right: [], picks: {} };
}

/** What an info page is begun from: each part in a row of its own. */
export function pageModel(...list: Block[]): Model {
  return { page: true, rows: list.map((block) => [newArea([block])]), right: [], picks: {} };
}

const UNTOUCHED: PickSettings = { pick: 'one', touched: false };

const holdsMap = (area: StudioArea) => area.blocks.some((block) => block.block === 'map');

const firstMap = (area: StudioArea) => area.blocks.find((block) => block.block === 'map');

/** A sound or video: nothing to answer with, to drag or to place. */
export const playable = (block: { block: string; kind?: string }) =>
  block.block === 'media' && (block.kind === 'sound' || block.kind === 'video');
export const isThing = (block: { block: string; kind?: string }) =>
  block.block === 'text' || (block.block === 'media' && !playable(block));
export const scaleIn = (area: StudioArea) => area.blocks.find((block) => block.block === 'scale');
/** The scales, each with what is placed on it. */
export const scales = (model: Model) =>
  areas(model).flatMap((area) => {
    const block = scaleIn(area);
    return block
      ? [{ block, scale: block.scale!, things: area.blocks.filter((each) => isThing(each)) }]
      : [];
  });
export const areas = (model: Model) => model.rows.flat();
export const blocks = (model: Model) => areas(model).flatMap((area) => area.blocks);
export const full = (block: Block) =>
  block.block === 'map' ||
  block.block === 'field' ||
  block.block === 'scale' ||
  (block.block === 'text' ? block.text.trim() : block.file) !== '';
/** Players pick among the blocks of this area. */
export const picksIn = (area: StudioArea) =>
  area.answers && !holdsMap(area) && !scaleIn(area) && !area.drag;
/** The maps that are answered on: the first of each area where players answer. */
export const askedMaps = (model: Model) =>
  areas(model).flatMap((area) =>
    area.answers && !scaleIn(area) && !area.drag ? (firstMap(area) ?? []) : [],
  );
export const fields = (model: Model) => blocks(model).filter((block) => block.block === 'field');
const pickable = (block: Block) => block.block !== 'field' && !playable(block);
/** The blocks to pick among, in the order of the areas. */
export const clicks = (model: Model) =>
  areas(model)
    .filter(picksIn)
    .flatMap((area) => area.blocks)
    .filter(pickable);
/**
 * The groups that are picked among, in the order of the design: an area with only a field is
 * answered by typing, and makes none.
 */
export function groups(model: Model): Group[] {
  const found = new Map<string, Group>();
  for (const area of areas(model).filter(picksIn)) {
    const blocks = area.blocks.filter(pickable);
    if (!blocks.length && area.blocks.some((block) => block.block === 'field')) {
      continue;
    }
    const group = found.get(area.group) ?? {
      id: area.group,
      ...(model.picks[area.group] ?? UNTOUCHED),
      areas: [],
      blocks: [],
    };
    group.areas.push(area);
    group.blocks.push(...blocks);
    found.set(area.group, group);
  }
  return [...found.values()];
}
/** Whether there is picking to do. */
export const picking = (model: Model) => groups(model).length > 0;
/** The answers there are, and those of them that are right. */
export const answers = (model: Model) => clicks(model).filter(full);
export const right = (model: Model) =>
  answers(model)
    .filter((block) => model.right.includes(block.id))
    .map((block) => block.id);
export const rightOf = (model: Model, { blocks }: Group) =>
  blocks.filter((block) => full(block) && model.right.includes(block.id)).map((block) => block.id);

/** Two right answers: most often both are to be found. The host's own choice stays. */
export function follow(model: Model, id: string): void {
  const group = groups(model).find((other) => other.id === id);
  if (group && !group.touched) {
    const pick = rightOf(model, group).length > 1 ? 'many' : 'one';
    model.picks[id] = { pick, touched: false };
  }
}

/**
 * Joins an area to the group `to`, or without one makes a group of its own of it again: a join
 * that is undone gives each group back what it had, from whichever end it is split.
 */
export function belongsWith(model: Model, areaId: string, to: string): void {
  const area = areas(model).find((other) => other.id === areaId)!;
  const from = area.group;
  const others = areas(model).filter((other) => other !== area && picksIn(other));
  const rest = others.filter((other) => other.group === from);
  if (to) {
    if (!rest.length) {
      area.own = from;
    }
    area.group = to;
  } else if (rest.length) {
    const free = (id: string | undefined) => !!id && !others.some((other) => other.group === id);
    const theirs = rest[0].own;
    if (free(area.own)) {
      // The area that was joined goes back.
      area.group = area.own!;
    } else if (free(theirs) && rest.every((other) => other.own === theirs)) {
      // Split from the other end: those that were joined go back, and this one keeps the group.
      for (const other of rest) {
        other.group = theirs!;
        delete other.own;
      }
      follow(model, theirs!);
    } else {
      // They were always one: both go on with what was written for it.
      area.group = randomUuid();
      model.picks[area.group] = { ...(model.picks[from] ?? UNTOUCHED) };
      const points = model.askPoints?.[from];
      if (points !== undefined) {
        model.askPoints = { ...model.askPoints, [area.group]: points };
      }
    }
    delete area.own;
  }
  follow(model, from);
  follow(model, area.group);
}

/**
 * What the groups are called on the screens, by the id of each: with one group, none. Of the model
 * as it will be saved, which leaves out the empty texts that name nothing.
 */
export function groupNames(model: Model) {
  const answered = new Set(clicks(model));
  return groupsOf(
    design(
      model,
      (block) => block.block !== 'text' || !!block.text.trim() || answered.has(block),
      (block) => stored(block, 'en'),
    ),
  );
}

/** How many things the question asks for. */
export const askCount = (model: Model) =>
  groups(model).length +
  askedMaps(model).length +
  fields(model).length +
  scales(model).length +
  drags(model).length;

/** What is left to do with a group: alone, and among several, where the message says which. */
const GROUP_TODO = {
  answers: ['studio.todo.answers', 'studio.todo.group.answers'],
  pictures: ['studio.todo.pictures', 'studio.todo.group.pictures'],
  flags: ['studio.todo.flags', 'studio.todo.group.flags'],
  tooMany: ['studio.todo.tooMany', 'studio.todo.group.tooMany'],
  right: ['studio.todo.right', 'studio.todo.group.right'],
} as const;

/** Why a group cannot be saved as it is, and the number of its first area. */
export function groupFault(model: Model): { key: string; number: number } | null {
  const all = groups(model);
  for (const group of all) {
    const given = group.blocks.filter(full).length;
    const media = group.blocks.filter((block) => block.block === 'media');
    const left: keyof typeof GROUP_TODO | null =
      given < 2
        ? media.length
          ? media.every((block) => block.kind === 'flag')
            ? 'flags'
            : 'pictures'
          : 'answers'
        : given > MAX.answers
          ? 'tooMany'
          : rightOf(model, group).length
            ? null
            : 'right';
    if (left) {
      const key = GROUP_TODO[left][all.length > 1 ? 1 : 0];
      // By the first of its areas.
      return { key, number: areas(model).indexOf(group.areas[0]) + 1 };
    }
  }
  return null;
}

/** A place to drag to: a block to pair with, or an area to sort into, with what names it. */
export interface Place {
  id: string;
  blocks: Block[];
}

export interface Dragging {
  area: StudioArea;
  drag: Drag;
  /** All that the area holds to drag, also what is still empty. */
  things: Block[];
  goals: Place[];
}

/**
 * The areas whose things are dragged, each with its places, which are found by where they stand:
 * to pair, the first area beside it where nothing is answered, or else the nearest above with
 * several blocks; to sort, the areas of the nearest row with several such.
 */
export function drags(model: Model): Dragging[] {
  const taken = new Set<StudioArea>();
  const free = (area: StudioArea) =>
    !area.answers && !area.drag && !taken.has(area) && area.blocks.every(isThing);
  return model.rows.flatMap((row, at) =>
    row.flatMap((area) => {
      const { drag } = area;
      if (!drag) {
        return [];
      }
      let goals: Place[];
      if (drag.kind === 'pairs') {
        const beside =
          row.find(free) ??
          model.rows
            .slice(0, at)
            .reverse()
            .flat()
            .find((other) => free(other) && other.blocks.length > 1);
        if (beside) {
          taken.add(beside);
        }
        goals = (beside?.blocks ?? []).map((block) => ({ id: block.id, blocks: [block] }));
      } else {
        const near = model.rows
          .map((other, i) => ({ away: Math.abs(i - at), places: other.filter(free) }))
          .filter(({ places }) => places.length > 1)
          .sort((a, b) => a.away - b.away)[0];
        goals = (near?.places ?? []).map((place) => {
          taken.add(place);
          return { id: place.id, blocks: place.blocks };
        });
      }
      return [{ area, drag, things: area.blocks.filter(isThing), goals }];
    }),
  );
}

/**
 * Where a thing belongs: what the host chose, if it is still a place; for a pair otherwise the
 * place at its own position, unless another thing has that one.
 */
export function goalOf({ things, goals, drag }: Dragging, thing: Block): string {
  const there = (id: string | undefined) => goals.some((goal) => goal.id === id);
  if (there(thing.to)) {
    return thing.to!;
  }
  if (drag.kind === 'sort') {
    return '';
  }
  const own = goals[things.indexOf(thing)]?.id;
  return own && !things.some((other) => other.to === own) ? own : '';
}

/** Whether what is paired with can be made into groups: they stand side by side, so only a few. */
export const fitsGroups = ({ goals }: Dragging) =>
  goals.filter((goal) => goal.blocks.some(full)).length <= MAX.beside;

/**
 * From pairs to sorting or back, with the question still whole: what the things were paired with
 * becomes the groups, each an area with its name, and what each thing belongs to goes along.
 */
export function switchDrag(model: Model, areaId: string, kind: 'pairs' | 'sort'): void {
  const dragging = drags(model).find(({ area }) => area.id === areaId)!;
  const { area, goals, drag } = dragging;
  const owners = new Map(dragging.things.map((thing) => [thing.id, goalOf(dragging, thing)]));
  /** The places to be, each with its block, and the id of what it was made from. */
  let kept: { block: Block; was: string }[];
  if (kind === 'sort') {
    const written = goals.filter((goal) => goal.blocks.some(full));
    kept = (written.length > 1 ? written : goals.slice(0, Math.max(2, written.length))).map(
      (goal) => ({ block: goal.blocks[0], was: goal.id }),
    );
    while (kept.length < 2) {
      kept.push({ block: newBlock('text'), was: '' });
    }
  } else {
    kept = goals.flatMap(({ id, blocks: names }) => {
      const block = names.find(full) ?? names[0];
      return block ? [{ block, was: id }] : [];
    });
  }
  // The blocks move, and what held nothing else goes with them.
  const moved = new Set(kept.map(({ block }) => block));
  for (const row of model.rows) {
    for (let i = row.length - 1; i >= 0; i--) {
      const other = row[i];
      if (other.blocks.some((block) => moved.has(block))) {
        other.blocks = other.blocks.filter((block) => !moved.has(block));
        if (!other.blocks.some(full)) {
          row.splice(i, 1);
        }
      }
    }
  }
  model.rows = model.rows.filter((row) => row.length);
  const at = model.rows.findIndex((row) => row.includes(area));
  const to = new Map<string, string>();
  if (kind === 'sort') {
    const groups = kept.map(({ block, was }) => {
      const group = newArea([block]);
      to.set(was, group.id);
      return group;
    });
    model.rows.splice(at, 0, groups);
    for (const thing of dragging.things) {
      thing.to = to.get(owners.get(thing.id)!);
    }
  } else {
    const places = kept.map(({ block, was }) => {
      to.set(was, block.id);
      return block;
    });
    // One partner each: a second thing of a group gets an empty place, for its own to be written.
    const taken = new Set<string>();
    for (const thing of dragging.things) {
      let goal = to.get(owners.get(thing.id)!);
      if (goal && taken.has(goal) && full(thing)) {
        const place = newBlock('text');
        places.push(place);
        goal = place.id;
      }
      if (goal && full(thing)) {
        taken.add(goal);
      }
      thing.to = goal;
    }
    const row = model.rows[at];
    const beside = newArea(places);
    if (row.length < MAX.beside) {
      row.splice(row.indexOf(area), 0, beside);
    } else {
      model.rows.splice(at, 0, [beside]);
    }
  }
  drag.kind = kind;
}

/** Where each filled thing belongs. */
function dragRight(dragging: Dragging): Record<string, string> {
  return Object.fromEntries(
    dragging.things.filter(full).flatMap((thing) => {
      const goal = goalOf(dragging, thing);
      return goal ? [[thing.id, goal]] : [];
    }),
  );
}

function dragTodo(dragging: Dragging): string | null {
  const things = dragging.things.filter(full);
  const goals = dragging.goals.filter((goal) => goal.blocks.some(full));
  if (dragging.drag.kind === 'pairs') {
    if (goals.length < 2 || goals.length > MAX_THINGS) {
      return 'studio.todo.pairGoals';
    }
  } else if (dragging.goals.length < 2 || goals.length < dragging.goals.length) {
    return 'studio.todo.groups';
  } else if (goals.length > MAX.areas) {
    return 'studio.todo.groups';
  }
  if (things.length < 2) {
    return 'studio.todo.dragged';
  }
  if (things.length > MAX_THINGS) {
    return 'studio.todo.tooManyDragged';
  }
  if (things.some((thing) => !goalOf(dragging, thing))) {
    return 'studio.todo.belongs';
  }
  const unwritten = things.some((thing) =>
    goals.every((goal) => goal.id !== goalOf(dragging, thing)),
  );
  return unwritten ? 'studio.todo.partner' : null;
}

/** How many things are judged by themselves. */
export const parts = (model: Model, expand: Expand) =>
  groups(model).length +
  askedMaps(model).reduce(
    (sum, { map, ask }) => sum + (ask!.do === 'name' ? expand(map!).length : 1),
    0,
  ) +
  scales(model).reduce((sum, { scale, things }) => sum + rowsOf(scale, things).length, 0) +
  drags(model).reduce((sum, { things }) => sum + things.length, 0) +
  fields(model).length;

/** Blocks that are gone, or no longer picked among, are no longer right. */
export function removeFrom(model: Model, gone: Block[]): void {
  model.right = model.right.filter((id) => !gone.some((block) => block.id === id));
}

/** The kinds of blocks that the studio can show. */
const KNOWN = ['text', 'media', 'map', 'field', 'scale'];

/**
 * With several groups, each area where one is picked among holds answers of that group only, and
 * nothing that would keep it from being picked in: one area is one group.
 */
function groupsFit(all: Design['rows'][number], asks: Ask[]): boolean {
  const picked = asks.filter((ask) => ask.do === 'click');
  if (picked.length < 2) {
    return true;
  }
  const others = new Set(
    asks.filter((ask) => ask.do !== 'click' && ask.do !== 'type').flatMap((ask) => ask.blocks),
  );
  return all.every((area) => {
    const own = picked.filter((ask) => area.blocks.some((block) => ask.blocks.includes(block.id)));
    return (
      !own.length ||
      (own.length === 1 &&
        area.blocks.every(
          (block) =>
            block.block !== 'map' &&
            block.block !== 'scale' &&
            !others.has(block.id) &&
            (!isThing(block as StoredBlock) || own[0].blocks.includes(block.id)),
        ))
    );
  });
}

/** Whether the studio can show everything in the design, so that saving drops nothing unseen. */
export function canOpen({ rows, asks }: Design): boolean {
  const all = rows.flat();
  const found = new Map(
    all.flatMap((area) => area.blocks as StoredBlock[]).map((block) => [block.id, block]),
  );
  const unknown = [...found.values()].some((block) => !KNOWN.includes(block.block));
  const asked = new Set(asks.flatMap((ask) => ask.blocks));
  if (unknown || !groupsFit(all, asks)) {
    return false;
  }
  if ([...found.values()].some((block) => block.block === 'field' && !asked.has(block.id))) {
    return false;
  }
  // Each scale has its things beside it in its area, and nothing else to place or to pin there.
  const scaled = all.filter((area) => area.blocks.some((block) => block.block === 'scale'));
  const scaleFits = scaled.every((area) => {
    const [scale, another] = area.blocks.filter((block) => block.block === 'scale');
    const ask = asks.find((ask) => ask.do === 'place' && ask.on === scale.id);
    return (
      !another &&
      !!ask &&
      ask.blocks.length === area.blocks.filter(isThing).length &&
      area.blocks.filter(isThing).every((block) => ask.blocks.includes(block.id)) &&
      !asks.some(
        (other) =>
          other.do !== 'type' &&
          other !== ask &&
          area.blocks.some((block) => other.blocks.includes(block.id)),
      )
    );
  });
  if (!scaleFits) {
    return false;
  }
  return asks.every((ask) => {
    const [first] = ask.blocks;
    if (ask.do === 'drag') {
      // The things are those of one area, and the places those that the studio would find.
      const made = fromDesign({ rows, asks });
      const found = drags(made).find((each) => each.drag.ask === ask.id);
      return (
        !!found &&
        found.things.length === ask.blocks.length &&
        found.things.every((thing) => ask.blocks.includes(thing.id)) &&
        JSON.stringify(found.goals.map((goal) => goal.id).sort()) ===
          JSON.stringify([...(ask.to ?? [])].sort())
      );
    }
    if (ask.do === 'place') {
      return scaled.some((area) => area.blocks.some((block) => block.id === ask.on));
    }
    if (ask.do === 'click') {
      return ask.blocks.every((id) => isThing(found.get(id) ?? { block: 'map' }));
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
  { copy = false, text = (block: DesignBlock) => block.text ?? '', language = 'en' } = {},
): Model {
  const ids = new Map<string, string>();
  const id = (old: string) => {
    const kept = copy ? randomUuid() : old;
    ids.set(old, kept);
    return kept;
  };
  const askOf = (block: string) => design.asks.find((ask) => ask.blocks.includes(block));
  // The ids that the asks with points of their own get.
  const own: Record<string, string> = {};
  const askId = (ask: Ask | undefined) => {
    const kept = ask && !copy ? ask.id : randomUuid();
    if (ask?.points !== undefined) {
      own[kept] = String(ask.points);
    }
    return kept;
  };
  const byCount = design.pointsByCount?.map(String);
  const places = design.asks.filter((ask) => ask.do === 'place');
  const values = (ask: Ask | undefined) =>
    (ask?.right as { values?: Record<string, number> } | undefined)?.values ?? {};
  const dragged = design.asks.filter((ask) => ask.do === 'drag');
  const dragOf = (area: { blocks: DesignBlock[] }) =>
    dragged.find((ask) => area.blocks.some((block) => ask.blocks.includes(block.id)));
  const drag = (ask: Ask): Drag => ({
    ask: askId(ask),
    // A type and a stored design hold the places, which are areas when sorting.
    kind: design.rows.flat().some((area) => ask.to?.includes(area.id)) ? 'sort' : 'pairs',
  });
  // Each click ask is a group, whose id its areas share.
  const groupOf = new Map<string, string>();
  const picks: Model['picks'] = {};
  for (const ask of design.asks.filter((ask) => ask.do === 'click')) {
    const group = askId(ask);
    for (const block of ask.blocks) {
      groupOf.set(block, group);
    }
    picks[group] = {
      pick: ask.pick ?? 'one',
      // A stored choice is the host's, and so is a type's "several": marking must not change it.
      touched: ask.pick === 'many' || (!copy && !!(ask.right as string[] | undefined)?.length),
    };
  }
  const rows: StudioArea[][] = design.rows.map((row) =>
    row.map((area) => ({
      id: id(area.id),
      group: area.blocks.flatMap((block) => groupOf.get(block.id) ?? [])[0] ?? randomUuid(),
      ...(dragOf(area) ? { drag: drag(dragOf(area)!) } : {}),
      // A field is answered wherever it is: it makes no answers of its neighbours. What is placed
      // on a scale is no answer to pick.
      answers: area.blocks.some((block) =>
        ['click', 'pin', 'name', 'drag'].includes(askOf(block.id)?.do ?? ''),
      ),
      blocks: inStudioOrder(area.blocks as StoredBlock[], places).map((block): Block => {
        const ask = askOf(block.id);
        const value = ask?.do === 'place' ? values(ask)[block.id] : undefined;
        const on =
          block.block === 'scale' ? places.find((each) => each.on === block.id) : undefined;
        return {
          id: id(block.id),
          block: block.block as Block['block'],
          text: block.block === 'text' ? text(block) : '',
          file: block.file ?? '',
          width: block.width,
          height: block.height,
          ...(block.block === 'map' ? { map: mapOf(block), ask: mapAskOf(ask, askId(ask)) } : {}),
          ...(block.block === 'field' ? { field: fieldOf(block, ask, askId(ask)) } : {}),
          ...(block.block === 'scale' ? { scale: scaleOf(block, on, askId(on)) } : {}),
          ...(value === undefined ? {} : { value: String(value) }),
          ...(block.step ? { step: block.step } : {}),
          ...(block.stays || design.replaceClues ? { stays: !!block.stays } : {}),
          ...(block.kind ? { kind: block.kind } : {}),
          ...(block.parts
            ? {
                parts: block.parts.map(({ from = 0, to = 0, step }) => ({
                  from: formatTime(from, language),
                  to: formatTime(to, language),
                  ...(step ? { step } : {}),
                })),
              }
            : {}),
          ...(copy && block.block === 'media' ? { suggested: true } : {}),
        };
      }),
    })),
  );
  // Where each thing belongs, once all places have their new ids.
  for (const ask of dragged) {
    for (const [thing, to] of Object.entries((ask.right ?? {}) as Record<string, string>)) {
      const block = rows
        .flat()
        .flatMap((area) => area.blocks)
        .find((each) => each.id === ids.get(thing));
      if (block) {
        block.to = ids.get(to);
      }
    }
  }
  const clues =
    stepsOf(design) > 1
      ? {
          clues: true,
          ...(design.replaceClues ? { replace: true } : {}),
          // A stored question's points are the host's own.
          ...(copy
            ? {}
            : {
                cluePoints: Object.fromEntries(
                  (design.stepPoints ?? []).map((points, i) => [i + 2, String(points)]),
                ),
              }),
        }
      : {};
  const scored = (): Partial<Model> =>
    byCount
      ? { scoring: 'count', countPoints: byCount }
      : Object.keys(own).length
        ? { scoring: 'asks', askPoints: own }
        : {};
  const right = design.asks
    .filter((ask) => ask.do === 'click')
    .flatMap((ask) => (ask.right ?? []) as string[])
    .map((old) => ids.get(old)!);
  const page = design.asks.length ? {} : { page: true };
  return { ...page, rows, right, picks, ...clues, ...scored() };
}

/** The scale first, and with words its things in the order that is right. */
function inStudioOrder(list: StoredBlock[], places: Ask[]): StoredBlock[] {
  const scale = list.find((block) => block.block === 'scale');
  if (!scale) {
    return list;
  }
  const right = places.find((ask) => ask.on === scale.id)?.right as
    { values?: Record<string, number> } | undefined;
  const value = (block: StoredBlock) => right?.values?.[block.id] ?? 0;
  const rest = list.filter((block) => block !== scale);
  return [scale, ...(scale.low === undefined ? rest : rest.sort((a, b) => value(a) - value(b)))];
}

function scaleOf(block: DesignBlock, ask: Ask | undefined, id: string): Scale {
  const right = (ask?.right ?? {}) as { full?: number; none?: number };
  const written = (value: number | undefined) => (value === undefined ? undefined : String(value));
  return {
    ...newScale(id),
    words: block.low !== undefined,
    years: !!block.years,
    min: written(block.falling ? block.max : block.min) ?? '0',
    max: written(block.falling ? block.min : block.max) ?? '100',
    unit: block.unit ?? '',
    low: block.low ?? '',
    high: block.high ?? '',
    growing: !!block.growing,
    rule: ask?.rule ?? 'near',
    full: written(right.full),
    none: written(right.none),
  };
}

const mapOf = ({ view, country, layers, marks, set, layerSteps }: StoredBlock): MapSettings => ({
  view: view ?? WORLD,
  ...(country ? { country } : {}),
  layers: layers ?? [],
  ...(marks ? { marks } : {}),
  ...(set ? { set } : {}),
  ...(layerSteps ? { layerSteps } : {}),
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
export function limits({ value, full, none }: Field, language: string) {
  const near = full ?? '0';
  return { full: near, none: none ?? String(noneFrom(numberOf(value, language), near, language)) };
}

/** From how far off a number gives nothing, if the host has not said. */
function noneFrom(right: number | null, full: string, language: string): number {
  // Most likely a year, where half of the number would count almost any guess (M18). It is never
  // less than what the host lets give all the points.
  if (right !== null && Number.isInteger(right) && right >= 1000 && right <= 2100) {
    const near = numberOf(full, language) ?? 0;
    return near > 10 ? near * 2 : 10;
  }
  return right ? Math.max(1, nice(Math.abs(right) * 0.5)) : 1;
}

const distance = (text: string, language: string, min: number, max: number) => {
  const km = numberOf(text, language);
  return km !== null && km >= min && km <= max ? km : null;
};

/** What is right on the map as it is saved, or null while it cannot be. */
export function pinRight(
  { right, full, none }: MapAsk,
  points: number,
  language: string,
): Target | null {
  if (!right || 'area' in right) {
    return right;
  }
  const near = distance(full, language, 1, DISTANCE.full);
  const far =
    points > 0 && points < PARTLY_FROM ? near : distance(none, language, near ?? 1, DISTANCE.none);
  const name = right.name?.trim();
  return name && near !== null && far !== null
    ? { lat: right.lat, lon: right.lon, name, full: near, none: far }
    : null;
}

/** What a number field counts as right, or null while it cannot be told. */
export function numberRight(field: Field, points: number, language: string): TypedRight | null {
  const shown = limits(field, language);
  const value = numberOf(field.value, language);
  const near = numberOf(shown.full, language);
  const far = points > 0 && points < PARTLY_FROM ? near : numberOf(shown.none, language);
  return value !== null && near !== null && near >= 0 && far !== null && far >= near
    ? { value, full: near, none: far }
    : null;
}

/** With words only the order counts. */
export const ruleOf = ({ words, rule }: Scale) => (words ? 'order' : rule);

/** Years have no growing steps, whatever was chosen for numbers. */
export const grows = ({ growing, years }: Scale) => growing && !years;

/** The smallest and largest of a scale of numbers, or null while they cannot be. */
function ends(scale: Scale, language: string): { min: number; max: number } | null {
  const first = numberOf(scale.min, language);
  const last = numberOf(scale.max, language);
  if (first === null || last === null || first === last) {
    return null;
  }
  const [min, max] = [Math.min(first, last), Math.max(first, last)];
  // Years go from the earlier to the later.
  if (scale.years && !(Number.isInteger(min) && Number.isInteger(max) && first === min)) {
    return null;
  }
  return !grows(scale) || min > 0 ? { min, max } : null;
}

/** A scale's distances as they are shown: the host's, or good ones. */
export function scaleLimits(scale: Scale, points: number, language: string) {
  const { min, max } = ends(scale, language) ?? { min: 0, max: 100 };
  const few = points > 0 && points < PARTLY_FROM;
  const [full, none] = grows(scale)
    ? [few ? 25 : 10, 100]
    : [few ? nice((max - min) * 0.04) : 0, nice((max - min) * 0.25)];
  const shown = scale.full ?? String(full);
  return {
    full: shown,
    none: scale.none ?? String(Math.max(none, (numberOf(shown, language) ?? 0) * 2)),
  };
}

/** How a scale's answers are judged, for those with numbers that can be told. */
export function scaleJudging(scale: Scale, points: number, language: string) {
  const shown = scaleLimits(scale, points, language);
  const full = numberOf(shown.full, language);
  const none = points > 0 && points < PARTLY_FROM ? full : numberOf(shown.none, language);
  return full !== null && full >= 0 && none !== null && none >= full ? { full, none } : null;
}

/** Where each thing belongs, as far as it is written; with words by the order of the list. */
function scaleValues(scale: Scale, things: Block[], language: string): Record<string, number> {
  return Object.fromEntries(
    things.filter(full).flatMap((thing, index) => {
      const value = scale.words ? index + 1 : numberOf(thing.value ?? '', language);
      return value === null ? [] : [[thing.id, value]];
    }),
  );
}

/** What the only thing of a scale is called if the host writes nothing. */
const YOUR_ANSWER: Record<string, string> = { sv: 'Ditt svar', en: 'Your answer' };
export const yourAnswer = (language: string) => YOUR_ANSWER[language] ?? YOUR_ANSWER['en'];

/** A year that is erased leaves the minus that says before Christ: nothing is written then. */
const hasValue = ({ value }: Block) => !/^\s*[-−]?\s*$/.test(value ?? '');

/**
 * The rows of a scale that count: those that anything is written in, as the others are left out
 * when saved; all of them while none is.
 */
export function rowsOf(scale: Scale, things: Block[]): Block[] {
  const written = things.filter((thing) => full(thing) || (!scale.words && hasValue(thing)));
  return written.length ? written : things;
}

/**
 * The thing of a scale whose text may be left out: a text, near a value, with no other row that
 * anything is written in.
 */
export function soleThing(scale: Scale, things: Block[]): Block | undefined {
  if (ruleOf(scale) !== 'near') {
    return undefined;
  }
  const [one, another] = rowsOf(scale, things);
  return !another && one?.block === 'text' ? one : undefined;
}

const soleThings = (model: Model) =>
  scales(model).flatMap(({ scale, things }) => soleThing(scale, things) ?? []);

/** The model with a scale's only thing called something. */
function named(model: Model, language: string): Model {
  const unnamed = soleThings(model)
    .filter((thing) => !thing.text.trim())
    .map((thing) => thing.id);
  if (!unnamed.length) {
    return model;
  }
  const made = structuredClone(model);
  for (const block of blocks(made)) {
    if (unnamed.includes(block.id)) {
      block.text = yourAnswer(language);
    }
  }
  return made;
}

/** A row of a scale with a value, and nothing that the value could belong to. */
const orphan = (thing: Block) => !full(thing) && hasValue(thing);

/** Which row the message "thingText" is about, by the numbers that the studio shows. */
export function orphanAt(
  model: Model,
  language: string,
): { thing: number; number: number } | undefined {
  model = named(model, language);
  for (const [at, area] of areas(model).entries()) {
    const scale = scaleIn(area)?.scale;
    const thing = scale && !scale.words ? area.blocks.filter(isThing).findIndex(orphan) : -1;
    if (thing >= 0) {
      return { thing: thing + 1, number: at + 1 };
    }
  }
  return undefined;
}

function scaleTodo(scale: Scale, things: Block[], points: number, language: string): string | null {
  const filled = things.filter(full);
  // A value that nothing is written for would be dropped.
  if (!scale.words && things.some(orphan)) {
    return 'studio.todo.thingText';
  }
  if (filled.length < (ruleOf(scale) === 'order' ? 2 : 1)) {
    return ruleOf(scale) === 'order' ? 'studio.todo.things' : 'studio.todo.thing';
  }
  if (filled.length > MAX_THINGS) {
    return 'studio.todo.tooManyThings';
  }
  if (scale.words) {
    return scale.low.trim() && scale.high.trim() ? null : 'studio.todo.words';
  }
  const range = ends(scale, language);
  if (!range) {
    return scale.years ? 'studio.todo.yearEnds' : 'studio.todo.ends';
  }
  const values = scaleValues(scale, things, language);
  if (
    filled.some(
      ({ id }) =>
        values[id] === undefined ||
        values[id] < range.min ||
        values[id] > range.max ||
        (scale.years && !Number.isInteger(values[id])),
    )
  ) {
    return scale.years ? 'studio.todo.yearValues' : 'studio.todo.values';
  }
  return ruleOf(scale) === 'order' || scaleJudging(scale, points, language)
    ? null
    : 'studio.todo.scaleDistances';
}

/** What is right in a field, as far as it is written. */
function typedRight(field: Field, points: number, language: string): TypedRight | null {
  if (field.how === 'number') {
    return numberRight(field, points, language);
  }
  if (field.how === 'list') {
    const own = lines(field.own);
    const items =
      field.list === 'own' ? field.items.filter((item) => own.includes(item)) : field.items;
    return items.length ? { items } : null;
  }
  // Without any, the host judges all.
  return { texts: lines(field.texts) };
}

function fieldTodo(field: Field, points: number, language: string): string | null {
  if (field.how === 'number') {
    if (numberOf(field.value, language) === null) {
      return 'studio.todo.value';
    }
    return numberRight(field, points, language) ? null : 'studio.todo.numberDistances';
  }
  if (field.how === 'text') {
    const texts = lines(field.texts);
    return texts.length <= MAX_FIELD.right ? null : 'studio.todo.texts';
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
  return typedRight(field, points, language) ? null : 'studio.todo.items';
}

/** The parts of a block whose times can be told, as they are saved. */
export function playedParts({ parts }: Block): { from: number; to: number; step?: number }[] {
  return (parts ?? []).flatMap(({ from, to, step }) => {
    const start = parseTime(from);
    const end = parseTime(to);
    return start !== null && end !== null && end - start >= SHORTEST - 0.001
      ? [{ from: start, to: end, ...(step ? { step } : {}) }]
      : [];
  });
}

function partsTodo(model: Model, block: Block): string | null {
  const parts = block.parts ?? [];
  if (!block.file || !parts.length) {
    return null;
  }
  if (playedParts(block).length < parts.length) {
    return 'studio.todo.partTimes';
  }
  if (parts.length > MAX_PLAYED_PARTS) {
    return 'studio.todo.playedParts';
  }
  const own = block.step ?? 1;
  return model.clues && parts.every((part) => (part.step ?? own) > own)
    ? 'studio.todo.partStep'
    : null;
}

/** What is left to do with the sounds and videos. */
function playableTodo(model: Model): string | null {
  const played = blocks(model).filter(playable);
  if (played.length > MAX_PLAYABLE) {
    return 'studio.todo.playable';
  }
  for (const block of played) {
    const left = partsTodo(model, block);
    if (left) {
      return left;
    }
  }
  return null;
}

/** The key of what is left to do before the question or page can be saved, or null. */
export function todo(
  model: Model,
  points: number,
  expand: Expand,
  language: string,
): string | null {
  model = named(model, language);
  if (model.page) {
    return blocks(model).some(full) ? playableTodo(model) : 'studio.todo.page';
  }
  const worth = worthAt(model, expand, points);
  const maps = askedMaps(model);
  const typed = fields(model);
  const placed = scales(model);
  const dragged = drags(model);
  const asks = askCount(model);
  if (!asks) {
    return 'studio.todo.area';
  }
  if (asks > MAX_ASKS) {
    return 'studio.todo.asks';
  }
  const fault = groupFault(model);
  if (fault) {
    return fault.key;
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
    } else if (!pinRight(ask!, worth(ask!.id), language)) {
      return 'studio.todo.distances';
    }
  }
  for (const { scale, things } of placed) {
    const left = scaleTodo(scale, things, worth(scale.ask), language);
    if (left) {
      return left;
    }
  }
  for (const dragging of dragged) {
    const left = dragTodo(dragging);
    if (left) {
      return left;
    }
  }
  for (const { field } of typed) {
    const left = fieldTodo(field!, worth(field!.ask), language);
    if (left) {
      return left;
    }
  }
  if (parts(model, expand) > MAX_PARTS) {
    return 'studio.todo.parts';
  }
  return (
    playableTodo(model) ??
    clueTodo(
      model,
      design(model, full, (block) => stored(block, language)),
      points,
    ) ??
    pointsTodo(model, points, expand)
  );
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
  // Each group's ask, by the first of its blocks that is kept.
  const picked = new Map(
    groups(model).flatMap((group) => {
      const kept = group.blocks.filter(keep);
      const ask: Ask = {
        id: group.id,
        do: 'click',
        blocks: kept.map((block) => block.id),
        pick: group.pick,
      };
      return kept.length ? [[kept[0].id, ask] as const] : [];
    }),
  );
  const maps = new Set(askedMaps(model).map((block) => block.id));
  const asks: Ask[] = [];
  const dragged = drags(model);
  // In the order of the blocks, with all that is picked in a group in one.
  for (const block of blocks(model)) {
    if (maps.has(block.id)) {
      asks.push({ id: block.ask!.id, do: block.ask!.do, blocks: [block.id] });
    } else if (block.block === 'field') {
      asks.push({ id: block.field!.ask, do: 'type', blocks: [block.id] });
    } else if (block.block === 'scale') {
      const { things, scale } = scales(model).find((each) => each.block === block)!;
      asks.push({
        id: scale.ask,
        do: 'place',
        blocks: things.filter(keep).map((thing) => thing.id),
        on: block.id,
        rule: ruleOf(scale),
      });
    } else if (dragged.some((each) => each.things[0] === block)) {
      const { area, drag, things, goals } = dragged.find((each) => each.things[0] === block)!;
      const there = new Set(
        rows.flat().flatMap((other) => [other.id, ...other.blocks.map((each) => each.id)]),
      );
      asks.push({
        id: drag.ask,
        do: 'drag',
        blocks: area.blocks.filter((each) => things.includes(each) && keep(each)).map((b) => b.id),
        to: goals.map((goal) => goal.id).filter((id) => there.has(id)),
      });
    } else if (picked.has(block.id)) {
      asks.push(picked.get(block.id)!);
    }
  }
  // While there is nothing to pick yet, so that a question always has an ask. A page has none.
  if (!asks.length && !model.page) {
    const [{ group }] = areas(model);
    asks.push({ id: group, do: 'click', blocks: [], pick: model.picks[group]?.pick ?? 'one' });
  }
  return withClues(model, { rows, asks });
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

/** A scale as it is saved, or as far as it can be shown while it is being written. */
function scaleBlock(id: string, scale: Scale, language: string): DesignBlock {
  if (scale.words) {
    return { id, block: 'scale', low: scale.low.trim(), high: scale.high.trim() };
  }
  const first = numberOf(scale.min, language) ?? 0;
  const written = numberOf(scale.max, language);
  const usable = written !== null && (scale.years ? written > first : written !== first);
  const last = usable ? written : first + 100;
  const [min, max] = [Math.min(first, last), Math.max(first, last)];
  const unit = scale.years ? '' : scale.unit.trim();
  return {
    id,
    block: 'scale',
    min,
    max,
    ...(unit ? { unit } : {}),
    ...(grows(scale) && min > 0 ? { growing: true } : {}),
    ...(first > last ? { falling: true } : {}),
    ...(scale.years ? { years: true } : {}),
  };
}

function stored(one: Block, language: string): DesignBlock {
  const made = content(one, language);
  // Also while the earlier clues are kept, so that the choice is not lost.
  return one.stays && (one.step ?? 1) < 2 && (one.block === 'text' || one.block === 'media')
    ? { ...made, stays: true }
    : made;
}

function content(one: Block, language: string): DesignBlock {
  const { id, block, text, file, map, field, scale, kind } = one;
  if (kind && file) {
    // The steps of the parts are added with those of the clues.
    const parts = playedParts(one).map(({ from, to }) => ({ from, to }));
    return { id, block, file, kind, ...(parts.length ? { parts } : {}) };
  }
  if (block === 'scale') {
    return scaleBlock(id, scale!, language);
  }
  if (block === 'map') {
    return { id, block, ...mapBlock(map!) };
  }
  if (block === 'field') {
    return fieldBlock(id, field!);
  }
  return block === 'text' ? { id, block, text: text.trim() } : { id, block, file };
}

/** What is right, by the id of each ask: for a name on the map the ids of the marks. */
export function solutionOf(
  model: Model,
  points: number,
  expand: Expand,
  language: string,
): DesignSolution {
  model = named(model, language);
  const worth = worthAt(model, expand, points);
  const solution: DesignSolution = {};
  for (const group of groups(model)) {
    const marked = rightOf(model, group);
    if (marked.length) {
      solution[group.id] = marked;
    }
  }
  for (const { map, ask } of askedMaps(model)) {
    if (ask!.do === 'name') {
      solution[ask!.id] = expand(map!).map(markId);
    } else {
      const target = pinRight(ask!, worth(ask!.id), language);
      if (target) {
        solution[ask!.id] = target;
      }
    }
  }
  for (const { scale, things } of scales(model)) {
    const values = scaleValues(scale, things, language);
    if (Object.keys(values).length) {
      solution[scale.ask] = values;
    }
  }
  for (const dragging of drags(model)) {
    const right = dragRight(dragging);
    if (Object.keys(right).length) {
      solution[dragging.drag.ask] = right;
    }
  }
  for (const { field } of fields(model)) {
    const typed = typedRight(field!, worth(field!.ask), language);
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
  language: string,
): Design {
  model = named(model, language);
  const made = design(model, full, (block) => stored(block, language));
  const solution = solutionOf(model, points, expand, language);
  for (const ask of made.asks) {
    if (ask.do === 'place') {
      const { scale } = scales(model).find((each) => each.scale.ask === ask.id)!;
      const values = (solution[ask.id] ?? {}) as Record<string, number>;
      const judging = () => scaleJudging(scale, worthAt(model, expand, points)(ask.id), language)!;
      ask.right = ask.rule === 'near' ? { values, ...judging() } : { values };
    } else if (ask.do !== 'name') {
      ask.right = solution[ask.id] ?? (ask.do === 'click' ? [] : undefined);
    }
  }
  withPoints(made, model, points, expand);
  if (!made.pointsByCount && parts(model, expand) > 1 && (minus.wrong || minus.missed)) {
    made.minus = minus;
  }
  const steps = stepsOf(made);
  if (steps > 1) {
    made.stepPoints = stepPointsOf(model, points, steps);
    if (model.replace) {
      made.replaceClues = true;
    }
  }
  return made;
}

/** Everything, also what is still empty, for the preview, with the marks that sets stand for. */
export function previewDesign(
  model: Model,
  points: number,
  expand: Expand,
  language: string,
): Design {
  model = named(model, language);
  // Rows of a scale that will be left out cannot be placed either.
  const unused = new Set(
    scales(model).flatMap(({ scale, things }) => {
      const rows = rowsOf(scale, things);
      return things.filter((thing) => !rows.includes(thing));
    }),
  );
  const made = design(
    model,
    (block) => !unused.has(block),
    (block) => {
      const { id, text, file, width, height } = block;
      if (block.block === 'map') {
        const marks = expand(block.map!);
        return stored({ ...block, map: { ...block.map!, marks, set: undefined } }, language);
      }
      if (block.block === 'field' || block.block === 'scale') {
        return stored(block, language);
      }
      const kept = block.stays && (block.step ?? 1) < 2 ? { stays: true } : {};
      if (block.kind) {
        return file ? stored(block, language) : { id, block: 'media', kind: block.kind, ...kept };
      }
      if (block.block === 'text') {
        const written = text.trim() ? { text: text.trim() } : {};
        return { id, block: 'text', ...written, ...kept };
      }
      return { id, block: 'media', ...(file ? { file, width, height } : {}), ...kept };
    },
  );
  // As a game sends them: by id, which says nothing of where they belong.
  for (const ask of made.asks) {
    if (ask.do === 'drag') {
      ask.blocks.sort();
    }
  }
  // Also areas without a block are seen while the question is made.
  made.rows = model.rows.map((row) =>
    row.map(
      (area) =>
        made.rows.flat().find((other) => other.id === area.id) ?? { id: area.id, blocks: [] },
    ),
  );
  const steps = stepsOf(made);
  if (steps > 1) {
    made.stepPoints = stepPointsOf(model, points, steps);
    if (model.replace) {
      made.replaceClues = true;
    }
  }
  return withPoints(made, model, points, expand);
}

/**
 * What belongs to a layout: a map, a field, and an empty picture box too, if the suggestion had it.
 * Never what is marked or right.
 */
const inLayout = (block: Block) => full(block) || (block.block === 'media' && !!block.suggested);

/** The layout to share: no pictures, nothing that says what is right, and only the ticked texts. */
export function typeDesign(model: Model, ticked: ReadonlySet<string>, language: string): Design {
  // A scale's only thing is there also without text: an ask needs something to place.
  const sole = new Set(soleThings(model));
  const kept = (block: Block) => sole.has(block) || inLayout(block);
  return design(model, kept, (block) => {
    const { id, text } = block;
    if (block.block === 'map') {
      const { view, country, layers } = mapBlock(block.map!);
      return { id, block: 'map', view, ...(country ? { country } : {}), layers };
    }
    if (block.block === 'scale') {
      return scaleBlock(id, block.scale!, language);
    }
    if (block.block === 'field') {
      const made = fieldBlock(id, block.field!);
      // An own list may tell what the question is about: only when ticked.
      return Array.isArray(made.list) && !ticked.has(id) ? { id, block: 'field' } : made;
    }
    if (block.kind) {
      return { id, block: 'media', kind: block.kind };
    }
    return block.block === 'text' && ticked.has(id) && text.trim()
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
  // Which group a block is in, counted in the order of the blocks: two groups of one kind are not
  // one group over two areas.
  const order = [
    ...new Set(
      rows
        .flat()
        .flatMap((area) => area.blocks)
        .flatMap((block) => asked(block.id) ?? [])
        .filter((ask) => ask.do === 'click'),
    ),
  ];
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
                  : block.block === 'scale'
                    ? [
                        block.min,
                        block.max,
                        block.unit,
                        // The server leaves out what is not so.
                        !!block.growing,
                        !!block.falling,
                        !!block.years,
                        block.low,
                        block.high,
                      ]
                    : null;
            const later = [block.step, block.layerSteps, block.kind];
            const group = ask && order.indexOf(ask);
            const how = [ask?.do, ask?.pick, ask?.rule, group];
            return JSON.stringify([block.block, how, settings, later]);
          })
          .filter((kind, i, all) => kind !== all[i - 1]),
      ),
    ),
  );
}

export interface ShapePart {
  key:
    | 'text'
    | 'picture'
    | 'flag'
    | 'sound'
    | 'video'
    | 'map'
    | 'field'
    | 'scale'
    | 'answer'
    | 'pictureAnswer'
    | 'flagAnswer';
  count: number;
}

/** What a layout holds, for the name it is suggested to have. */
export function shapeParts({ rows, asks }: Design): ShapePart[] {
  // What is picked among, or placed on a scale, counts as answers.
  const picked = new Set(
    asks.filter((ask) => ['click', 'place', 'drag'].includes(ask.do)).flatMap((ask) => ask.blocks),
  );
  const all = rows.flat().flatMap((area) => area.blocks);
  const chosen = all.filter((block) => picked.has(block.id));
  const shown = all.filter((block) => !picked.has(block.id));
  const media = chosen.length > 0 && chosen.every((block) => block.block === 'media');
  const flags = media && chosen.every((block) => block.kind === 'flag');
  const parts: ShapePart[] = [
    { key: 'text', count: shown.filter((block) => block.block === 'text').length },
    {
      key: 'picture',
      count: shown.filter((block) => block.block === 'media' && !block.kind).length,
    },
    { key: 'flag', count: shown.filter((block) => block.kind === 'flag').length },
    { key: 'sound', count: shown.filter((block) => block.kind === 'sound').length },
    { key: 'video', count: shown.filter((block) => block.kind === 'video').length },
    { key: 'map', count: all.filter((block) => block.block === 'map').length },
    { key: 'field', count: all.filter((block) => block.block === 'field').length },
    { key: 'scale', count: all.filter((block) => block.block === 'scale').length },
    { key: flags ? 'flagAnswer' : media ? 'pictureAnswer' : 'answer', count: chosen.length },
  ];
  return parts.filter((part) => part.count > 0);
}
