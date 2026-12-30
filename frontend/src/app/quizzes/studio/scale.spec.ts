import { TestBed } from '@angular/core/testing';
import { Model, canOpen, emptyModel, fromDesign, newBlock, questionDesign, todo } from './model';
import { placeShares } from './preview';

/** A scale with its things in the first area. */
function scaled(values: string[], points = 100): { model: Model; ids: string[]; points: number } {
  const model = emptyModel();
  const things = values.map((value, at) => ({
    ...newBlock('text'),
    text: `Thing ${at + 1}`,
    value,
  }));
  model.rows[0][0].blocks = [newBlock('scale'), ...things];
  return { model, ids: things.map((thing) => thing.id), points };
}

const scaleOf = (model: Model) => model.rows[0][0].blocks[0].scale!;
const expand = () => [];

describe('A scale as the studio saves it', () => {
  beforeEach(() => TestBed.configureTestingModule({}));

  it('says what is left to do', () => {
    const { model } = scaled(['', '']);
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.values');
    model.rows[0][0].blocks[1].value = '101';
    model.rows[0][0].blocks[2].value = '3';
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.values');
    model.rows[0][0].blocks[1].value = '1';
    expect(todo(model, 100, expand, 'en')).toBeNull();

    scaleOf(model).growing = true;
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.ends');
    scaleOf(model).growing = false;

    scaleOf(model).words = true;
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.words');
    model.rows[0][0].blocks.pop();
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.things');
  });

  it('puts the value of each thing and how near is right in the ask', () => {
    const { model, ids } = scaled(['10', '90']);
    const design = questionDesign(model, 100, { wrong: 0, missed: 0 }, expand, 'en');
    const [scale] = design.rows[0][0].blocks;
    expect(scale).toEqual({ id: scale.id, block: 'scale', min: 0, max: 100 });
    expect(design.asks).toEqual([
      {
        id: expect.any(String),
        do: 'place',
        blocks: ids,
        on: scale.id,
        rule: 'near',
        right: { values: { [ids[0]]: 10, [ids[1]]: 90 }, full: 0, none: 20 },
      },
    ]);
    expect(canOpen(design)).toBe(true);
    const opened = fromDesign(design);
    expect(questionDesign(opened, 100, { wrong: 0, missed: 0 }, expand, 'en')).toEqual(design);
  });

  it('takes the order of the list as right between two words, and keeps it when opened', () => {
    const { model, ids } = scaled(['', '']);
    Object.assign(scaleOf(model), { words: true, low: 'First', high: 'Last' });
    const design = questionDesign(model, 100, { wrong: 0, missed: 0 }, expand, 'en');
    expect(design.asks[0].rule).toBe('order');
    expect(design.asks[0].right).toEqual({ values: { [ids[0]]: 1, [ids[1]]: 2 } });

    // Saved in another order, as the server may have it.
    design.rows[0][0].blocks.reverse();
    const opened = fromDesign(design);
    expect(opened.rows[0][0].blocks.map((block) => block.text || block.block)).toEqual([
      'scale',
      'Thing 1',
      'Thing 2',
    ]);
  });
});

describe('Judging a scale in the preview, as the server does', () => {
  const right = { a: 1900, b: 1950, c: 2000 };

  it('gives all within the full distance, less with each step, and nothing beyond', () => {
    const shares = placeShares({ a: 1905, b: 1970, c: 1800 }, right, {
      rule: 'near',
      growing: false,
      full: 5,
      none: 35,
    });
    expect(shares).toEqual({ a: 1, b: 0.5, c: 0 });
  });

  it('counts the longest run that is in the right order', () => {
    const shares = placeShares({ a: 3, b: 1, c: 2 }, right, {
      rule: 'order',
      growing: false,
      full: 0,
      none: 0,
    });
    expect(shares).toEqual({ a: 0, b: 1, c: 1 });
  });
});
