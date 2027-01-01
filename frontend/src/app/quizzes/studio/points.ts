import { Design } from '../../game/design/design';
import { cut } from '../../game/design/parts';
import { wholeNumber } from '../validators';
import {
  Block,
  Expand,
  Model,
  areas,
  askedMaps,
  drags,
  fields,
  lines,
  parts,
  groupName,
  groups,
  rightOf,
  rowsOf,
  scales,
} from './model';

/** Points for each answer, or by the number right (docs/contracts/studio.md, ADR 0036). */

export const MAX_COUNTED = 20;
const MAX_POINTS = 2000;

export type Scoring = 'each' | 'asks' | 'count';

/** Why a choice is not to be had, or null. */
export function blocked(
  model: Model,
  expand: Expand,
  how: 'asks' | 'count',
): 'onePart' | 'clues' | 'tooMany' | null {
  const count = parts(model, expand);
  if (count < 2) {
    return 'onePart';
  }
  if (model.clues) {
    return 'clues';
  }
  return how === 'count' && count > MAX_COUNTED ? 'tooMany' : null;
}

/** The choice as it applies: where what was chosen cannot be had, each right part as usual. */
export function scoringOf(model: Model, expand: Expand): Scoring {
  const how = model.scoring;
  return how && !blocked(model, expand, how) ? how : 'each';
}

/** What is written for a right part of an ask, or else what each right part has. */
export const askPoints = (model: Model, ask: string, points: number) =>
  model.askPoints?.[ask] ?? String(points);

/** What a full answer to an ask is worth. By number right, a part is right or not: 1 says so. */
export function worthAt(model: Model, expand: Expand, points: number): (ask: string) => number {
  const how = scoringOf(model, expand);
  return (ask) =>
    how === 'count'
      ? 1
      : how === 'asks'
        ? (wholeNumber(askPoints(model, ask, points)) ?? points)
        : points;
}

/**
 * The points for 1 right, 2 right and so on, as written. One that is not written goes on as those
 * before it do: with nothing written, `points` for each.
 */
export function countPoints({ countPoints }: Model, points: number, count: number): string[] {
  const made: string[] = [];
  for (let i = 0; i < count; i++) {
    const own = countPoints?.[i];
    const last = i ? wholeNumber(made[i - 1]) : 0;
    const before = i > 1 ? wholeNumber(made[i - 2]) : 0;
    const step = i > 1 && before !== null ? Math.max(0, (last ?? 0) - before) : (last ?? 0);
    made.push(
      own ??
        (i === 0 ? String(points) : last === null ? '' : String(Math.min(MAX_POINTS, last + step))),
    );
  }
  return made;
}

const allowed = (text: string) => {
  const value = wholeNumber(text);
  return value !== null && value >= 0 && value <= MAX_POINTS;
};

/** Whether the points by number right fall somewhere. */
export function falls(counts: string[]): boolean {
  const values = counts.map(wholeNumber);
  return values.some((value, i) => i > 0 && value !== null && value < (values[i - 1] ?? 0));
}

/** One ask of the question, as the studio names it. */
export interface AskedPart {
  id: string;
  kind: 'click' | 'pin' | 'name' | 'type' | 'place' | 'pairs' | 'sort';
  /** The number of its area, from 1. */
  area: number;
  /** What it says or what is right in it, to tell it from the others. */
  hint: string;
  /** Whether it has several parts. */
  many: boolean;
  /** With several groups of choices: what this one is called, if by anything, and its number. */
  group?: { name: string | null; number: number };
}

const hintOf = (texts: string[]) =>
  cut(
    texts
      .map((text) => text.trim())
      .filter(Boolean)
      .join(', '),
  );

/** The asks of the question, in the order of the areas. */
export function askedParts(model: Model, expand: Expand): AskedPart[] {
  const all = areas(model);
  const areaOf = (block: Block) => all.findIndex((area) => area.blocks.includes(block)) + 1;
  const found: AskedPart[] = [];
  const add = (block: Block, ask: Omit<AskedPart, 'area' | 'many'>, count = 1) =>
    found.push({ ...ask, area: areaOf(block), many: count > 1 });
  const picked = groups(model);
  picked.forEach((group, i) => {
    const [first] = group.blocks;
    if (first) {
      const chosen = rightOf(model, group);
      const hint = hintOf(
        group.blocks.filter((block) => chosen.includes(block.id)).map((block) => block.text),
      );
      const name = groupName(model, group);
      const called = picked.length > 1 ? { group: { name: name && cut(name), number: i + 1 } } : {};
      add(first, { id: group.id, kind: 'click', hint, ...called });
    }
  });
  for (const block of askedMaps(model)) {
    const { ask, map } = block;
    const name = ask!.right && 'name' in ask!.right ? (ask!.right.name ?? '') : '';
    add(
      block,
      { id: ask!.id, kind: ask!.do, hint: hintOf(ask!.do === 'pin' ? [name] : []) },
      ask!.do === 'name' ? expand(map!).length : 1,
    );
  }
  for (const { scale, block, things } of scales(model)) {
    const hint = hintOf(things.map((thing) => thing.text));
    add(block, { id: scale.ask, kind: 'place', hint }, rowsOf(scale, things).length);
  }
  for (const { drag, things } of drags(model)) {
    if (things.length) {
      const hint = hintOf(things.map((thing) => thing.text));
      add(things[0], { id: drag.ask, kind: drag.kind, hint }, things.length);
    }
  }
  for (const block of fields(model)) {
    const field = block.field!;
    // A text beside it is what it is called; else what is right in it.
    const beside = all[areaOf(block) - 1].blocks.filter((other) => other.block === 'text');
    const answers =
      field.how === 'number'
        ? [field.value]
        : field.how === 'text'
          ? lines(field.texts).slice(0, 1)
          : field.list === 'own'
            ? field.items.slice(0, 1)
            : [];
    const hint = hintOf(beside.map((other) => other.text)) || hintOf(answers);
    add(block, { id: field.ask, kind: 'type', hint });
  }
  return found.sort((a, b) => a.area - b.area);
}

/** The points as they are saved, in a design that has its asks. */
export function withPoints(design: Design, model: Model, points: number, expand: Expand): Design {
  const how = scoringOf(model, expand);
  if (how === 'asks') {
    const worth = worthAt(model, expand, points);
    for (const ask of design.asks) {
      ask.points = worth(ask.id);
    }
  } else if (how === 'count') {
    design.pointsByCount = countPoints(model, points, parts(model, expand)).map(
      (text) => wholeNumber(text) ?? 0,
    );
  }
  return design;
}

/** The key of what is left to do with the points, or null. */
export function pointsTodo(model: Model, points: number, expand: Expand): string | null {
  const how = model.scoring;
  if (!how) {
    return null;
  }
  if (blocked(model, expand, how)) {
    return 'studio.todo.pointsChoice';
  }
  if (how === 'asks') {
    return askedParts(model, expand).every(({ id }) => allowed(askPoints(model, id, points)))
      ? null
      : 'studio.todo.points';
  }
  const counts = countPoints(model, points, parts(model, expand));
  if (!counts.every(allowed)) {
    return 'studio.todo.points';
  }
  if (falls(counts)) {
    return 'studio.todo.countFalls';
  }
  return wholeNumber(counts.at(-1)!) ? null : 'studio.todo.countZero';
}
