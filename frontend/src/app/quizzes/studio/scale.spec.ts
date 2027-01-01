import { TestBed } from '@angular/core/testing';
import {
  Model,
  canOpen,
  emptyModel,
  fromDesign,
  newBlock,
  questionDesign,
  shape,
  todo,
  typeDesign,
} from './model';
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

describe('A scale with one thing, years and falling numbers', () => {
  const saved = (model: Model) => questionDesign(model, 100, { wrong: 0, missed: 0 }, expand, 'en');

  it('calls the only thing "Your answer" if nothing is written, near a value', () => {
    const { model } = scaled(['10']);
    model.rows[0][0].blocks[1].text = '';

    expect(todo(model, 100, expand, 'en')).toBeNull();
    expect(saved(model).rows[0][0].blocks[1]).toMatchObject({ text: 'Your answer' });
    expect(questionDesign(model, 100, { wrong: 0, missed: 0 }, expand, 'sv').asks).toHaveLength(1);
    // The model keeps the box empty, with its placeholder.
    expect(model.rows[0][0].blocks[1].text).toBe('');
  });

  it('says what is missing by a value without text among several', () => {
    const { model } = scaled(['10', '20']);
    model.rows[0][0].blocks[2].text = '';

    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.thingText');
  });

  it('asks for one thing near a value, and for two only in order', () => {
    const { model } = scaled([]);
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.thing');
    scaleOf(model).rule = 'order';
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.things');
  });

  it('keeps years whole and from the earlier to the later, without unit or growth', () => {
    const { model } = scaled(['-30']);
    Object.assign(scaleOf(model), { years: true, min: '-5000', max: '500' });
    Object.assign(scaleOf(model), { unit: 'km', growing: true });

    const design = saved(model);
    expect(design.rows[0][0].blocks[0]).toEqual({
      id: expect.any(String),
      block: 'scale',
      min: -5000,
      max: 500,
      years: true,
    });
    expect(todo(model, 100, expand, 'en')).toBeNull();
    expect(saved(fromDesign(design))).toEqual(design);

    model.rows[0][0].blocks[1].value = '-30.5';
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.yearValues');
    scaleOf(model).min = '600';
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.yearEnds');
  });

  it('tells layouts apart that differ only in years or falling', () => {
    const { model } = scaled(['30']);
    const layout = () => shape(typeDesign(model, new Set(), 'en'));
    const plain = layout();

    scaleOf(model).years = true;
    expect(layout()).not.toBe(plain);
    Object.assign(scaleOf(model), { years: false, min: '100', max: '0' });
    expect(layout()).not.toBe(plain);
  });

  it('saves the larger end written first as falling, and opens it the same way', () => {
    const { model } = scaled(['30']);
    Object.assign(scaleOf(model), { min: '5000', max: '0' });

    const design = saved(model);
    expect(design.rows[0][0].blocks[0]).toMatchObject({ min: 0, max: 5000, falling: true });
    expect(todo(model, 100, expand, 'en')).toBeNull();
    const opened = fromDesign(design);
    expect(opened.rows[0][0].blocks[0].scale).toMatchObject({ min: '5000', max: '0' });
    expect(saved(opened)).toEqual(design);
    // A type keeps it.
    expect(typeDesign(model, new Set(), 'en').rows[0][0].blocks[0]).toMatchObject({
      falling: true,
    });

    scaleOf(model).max = '5000';
    expect(todo(model, 100, expand, 'en')).toBe('studio.todo.ends');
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
