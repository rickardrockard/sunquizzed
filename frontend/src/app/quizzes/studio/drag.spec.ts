import { TestBed } from '@angular/core/testing';
import { Design } from '../../game/design/design';
import {
  Model,
  canOpen,
  drags,
  fromDesign,
  goalOf,
  isThing,
  newBlock,
  questionDesign,
  todo,
  switchDrag,
  typeDesign,
} from './model';
import { canComeLater, turnOn } from './clues';

const text = (id: string, words?: string) => ({
  id,
  block: 'text',
  ...(words ? { text: words } : {}),
});

/** The built-in type "Make pairs", as the server has it. */
const pairs = {
  rows: [
    [{ id: 'a1', blocks: [text('b1')] }],
    [
      { id: 'a2', blocks: [text('b2'), text('b3'), text('b4')] },
      { id: 'a3', blocks: [text('b5'), text('b6'), text('b7')] },
    ],
  ],
  asks: [{ id: 'k1', do: 'drag', blocks: ['b5', 'b6', 'b7'], to: ['b2', 'b3', 'b4'] }],
} as Design;

/** And "Sort into groups". */
const sort = {
  rows: [
    [{ id: 'a1', blocks: [text('b1')] }],
    [
      { id: 'a2', blocks: [text('b2')] },
      { id: 'a3', blocks: [text('b3')] },
    ],
    [{ id: 'a4', blocks: [text('b4'), text('b5'), text('b6'), text('b7')] }],
  ],
  asks: [{ id: 'k1', do: 'drag', blocks: ['b4', 'b5', 'b6', 'b7'], to: ['a2', 'a3'] }],
} as Design;

const expand = () => [];
const left = (model: Model) => todo(model, 100, expand, 'en');
const saved = (model: Model) =>
  questionDesign(model, 100, { wrong: 0, missed: 0 }, expand, 'en') as Design;

/** Writes into every block, in the order they stand. */
function fill(model: Model): void {
  model.rows
    .flat()
    .flatMap((area) => area.blocks)
    .forEach((block, at) => (block.text = `Text ${at}`));
}

describe('Pairs and sorting as the studio saves them', () => {
  beforeEach(() => TestBed.configureTestingModule({}));

  it('pairs each thing with the one at its own place, until the host says otherwise', () => {
    expect(canOpen(pairs)).toBe(true);
    const model = fromDesign(pairs);
    const [dragging] = drags(model);
    expect(dragging.drag.kind).toBe('pairs');
    expect(left(model)).toBe('studio.todo.pairGoals');
    fill(model);
    expect(left(model)).toBeNull();

    const own = () => dragging.things.map((thing) => goalOf(dragging, thing));
    const goals = dragging.goals.map((goal) => goal.id);
    expect(own()).toEqual(goals);
    // Another takes the first place: the first thing is then without one.
    dragging.things[1].to = goals[0];
    expect(own()).toEqual(['', goals[0], goals[2]]);
    expect(left(model)).toBe('studio.todo.belongs');
  });

  it('turns pairs into groups and back with nothing left over, unnamed or lost', () => {
    const model = fromDesign(pairs);
    fill(model);
    const area = drags(model)[0].area.id;
    const names = () => drags(model)[0].goals.map((goal) => goal.blocks[0].text);
    const belongs = () => {
      const [dragging] = drags(model);
      return dragging.things.map(
        (thing) =>
          dragging.goals.find((goal) => goal.id === goalOf(dragging, thing))?.blocks[0].text,
      );
    };
    const before = { names: names(), belongs: belongs() };
    const blocks = () => model.rows.flat().flatMap((each) => each.blocks).length;
    const count = blocks();

    switchDrag(model, area, 'sort');
    expect(left(model)).toBeNull();
    expect({ names: names(), belongs: belongs() }).toEqual(before);
    expect(blocks()).toBe(count);

    // Two things in one group: as pairs the second needs a partner of its own, to be written.
    const [dragging] = drags(model);
    dragging.things[1].to = dragging.goals[0].id;
    switchDrag(model, area, 'pairs');
    expect(names()).toEqual([...before.names, '']);
    expect(left(model)).toBe('studio.todo.partner');
    drags(model)[0].goals[3].blocks[0].text = 'Another';
    expect(left(model)).toBeNull();
  });

  it('asks which group each thing goes in, and keeps it when the question is opened', () => {
    expect(canOpen(sort)).toBe(true);
    const model = fromDesign(sort);
    fill(model);
    const [dragging] = drags(model);
    expect(dragging.drag.kind).toBe('sort');
    expect(left(model)).toBe('studio.todo.belongs');

    const [first, second] = dragging.goals.map((goal) => goal.id);
    dragging.things.forEach((thing, at) => (thing.to = at ? second : first));
    expect(left(model)).toBeNull();

    const design = saved(model);
    const [ask] = design.asks;
    expect(ask.do).toBe('drag');
    expect(ask.blocks).toEqual(dragging.things.map((thing) => thing.id).sort());
    // The places are areas, each with the block that names it.
    expect(ask.to).toEqual(design.rows[1].map((area) => area.id));
    expect(Object.values(ask.right as Record<string, string>).sort()).toEqual(
      [ask.to![0], ask.to![1], ask.to![1], ask.to![1]].sort(),
    );
    expect(canOpen(design)).toBe(true);
    const opened = fromDesign(design);
    expect(saved(opened)).toEqual(design);
    expect(opened.rows.flat().flatMap((area) => area.blocks.filter(isThing))).toHaveLength(7);
  });

  it('shares a type without saying where anything belongs', () => {
    const model = fromDesign(pairs);
    fill(model);
    const [ask] = typeDesign(model, new Set(), 'en').asks;
    expect(ask.to).toHaveLength(3);
    expect(ask.right).toBeUndefined();
  });

  it('lets clues come in the question, but not in what is dragged or dragged to', () => {
    const model = fromDesign(sort);
    fill(model);
    const [dragging] = drags(model);
    dragging.things.forEach((thing) => (thing.to = dragging.goals[0].id));
    turnOn(model);
    model.rows[0][0].blocks.push({ ...newBlock('text'), text: 'Another clue', step: 2 });
    const [group] = model.rows[1];
    expect(canComeLater(model, group, group.blocks[0])).toBe(false);
    // Left from before the area was dragged to: it is not saved.
    group.blocks[0].step = 2;
    const design = saved(model);
    expect(design.rows[0][0].blocks.map((block) => block.step)).toEqual([undefined, 2]);
    expect(
      design.rows
        .slice(1)
        .flat()
        .flatMap((area) => area.blocks.map((b) => b.step)),
    ).toEqual(Array(6).fill(undefined));
    expect(design.stepPoints).toHaveLength(1);
    expect(saved(fromDesign(design))).toEqual(design);
  });

  it('does not open a design whose places it would not find again', () => {
    const elsewhere = structuredClone(pairs);
    elsewhere.asks[0].to = ['b1', 'b2', 'b3'];
    expect(canOpen(elsewhere)).toBe(false);
  });
});
