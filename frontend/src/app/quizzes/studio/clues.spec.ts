import { TestBed } from '@angular/core/testing';
import { StudioClues } from './clues-card';
import { atStep, chooseStays, nextLayerStep, stepPointsOf, turnOn } from './clues';
import { Model, emptyModel, fromDesign, newBlock, questionDesign, todo, typeDesign } from './model';
import { provideTranslations } from '../../i18n/provide-translations';

/** A question of three texts and a field with what is right. */
function clued(): Model {
  const model = emptyModel();
  const field = newBlock('field');
  field.field!.texts = 'New Zealand';
  model.rows = [
    [
      {
        ...model.rows[0][0],
        blocks: [
          newBlock('text', 'Island country'),
          newBlock('text', 'Sheep'),
          newBlock('text', 'Wellington'),
        ],
      },
    ],
    [{ id: 'a2', answers: false, group: 'g', blocks: [field] }],
  ];
  turnOn(model);
  return model;
}

const expand = () => [];
const left = (model: Model, points = 1000) => todo(model, points, expand, 'en');
const made = (model: Model, points = 1000) =>
  questionDesign(model, points, { wrong: 0, missed: 0 }, expand, 'en');

describe('Clues in the studio', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideTranslations()] }));

  it('brings each clue after the first a step later, for evenly fewer points', () => {
    const model = clued();
    expect(left(model)).toBeNull();
    const design = made(model);
    expect(design.rows[0][0].blocks.map((block) => block.step)).toEqual([undefined, 2, 3]);
    expect(design.stepPoints).toEqual([650, 350]);
    // With one point to begin with there is nothing to take away.
    expect(stepPointsOf(model, 1, 3)).toEqual([1, 1]);
    expect(stepPointsOf(model, 3, 3)).toEqual([2, 1]);
    expect(atStep(design, 2).rows[0][0].blocks[2]).toEqual({
      id: model.rows[0][0].blocks[2].id,
      block: 'text',
      step: 3,
      hidden: true,
    });
  });

  it('keeps the choice that a new clue replaces the one before', () => {
    const model = clued();
    expect(made(model).replaceClues).toBeUndefined();
    model.replace = true;
    const design = made(model);
    expect(design.replaceClues).toBe(true);
    expect(made(fromDesign(design))).toEqual(design);
    // A type holds no such thing.
    expect(typeDesign(model, new Set(), 'en').replaceClues).toBeUndefined();
  });

  it('suggests what stays by where it stands, and keeps what is chosen', () => {
    const model = clued();
    // Each area: several from the start, one, and one where nothing comes later.
    const text = (step?: number) => ({ ...newBlock('text', 'Is it?'), ...(step ? { step } : {}) });
    const several = [text(), text(), text(2)];
    const field = model.rows[1];
    model.rows = [
      [{ id: 'a', answers: false, group: 'g', blocks: several }],
      [{ id: 'b', answers: false, group: 'g', blocks: [text(), text(2)] }],
      [{ id: 'c', answers: false, group: 'g', blocks: [text()] }],
      field,
    ];
    chooseStays(model);
    const stays = () =>
      model.rows
        .flat()
        .slice(0, 3)
        .flatMap((area) => area.blocks.map((block) => block.stays));
    expect(stays()).toEqual([true, false, undefined, false, undefined, true]);

    several[0].stays = false;
    several[1].stays = true;
    chooseStays(model);
    expect(stays()).toEqual([false, true, undefined, false, undefined, true]);
    model.replace = true;
    const design = made(model);
    const texts = design.rows.flat().slice(0, 3);
    expect(texts.flatMap((area) => area.blocks.map((block) => block.stays))).toEqual([
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      true,
    ]);
    expect(made(fromDesign(design))).toEqual(design);
    // Kept earlier clues lose nothing, and a type holds none of it.
    model.replace = false;
    expect(made(fromDesign(made(model))).rows).toEqual(made(model).rows);
    expect(JSON.stringify(typeDesign(model, new Set(), 'en'))).not.toContain('stays');
  });

  it('keeps the host’s own points, and opens a stored question with them', () => {
    const model = clued();
    model.cluePoints = { 2: '900' };
    const design = made(model);
    expect(design.stepPoints).toEqual([900, 350]);
    expect(made(fromDesign(design))).toEqual(design);
    // A layout holds the steps, and no points.
    const layout = typeDesign(model, new Set(), 'en');
    expect(layout.rows[0][0].blocks[2].step).toBe(3);
    expect(layout.stepPoints).toBeUndefined();
  });

  it('says what is left to do', () => {
    const model = clued();
    model.cluePoints = { 2: '1500' };
    expect(left(model)).toBe('studio.todo.cluePoints');
    model.cluePoints = {};
    model.rows[0][0].blocks[1].step = 3;
    expect(left(model)).toBe('studio.todo.clueGap');
    for (const block of model.rows[0][0].blocks) {
      block.step = 1;
    }
    expect(left(model)).toBe('studio.todo.clues');
    turnOn(model);
    expect(made(model).stepPoints).toBeUndefined();
  });

  it('makes a layer of a map come later with each press, and then takes it away', () => {
    expect(nextLayerStep(false, 1, 1)).toBe(1);
    expect(nextLayerStep(true, 1, 1)).toBe(2);
    expect(nextLayerStep(true, 2, 2)).toBe(3);
    expect(nextLayerStep(true, 3, 2)).toBeNull();
  });

  it('shows the points of each step to change, the first of them the question’s own', async () => {
    const fixture = TestBed.createComponent(StudioClues);
    fixture.componentRef.setInput('design', clued());
    fixture.componentRef.setInput('count', 3);
    fixture.componentRef.setInput('points', '1000');
    await fixture.whenStable();
    const inputs = [...(fixture.nativeElement as HTMLElement).querySelectorAll('input')];
    expect(inputs.map((input) => input.value)).toEqual(['on', '1000', '650', '350']);
    inputs[2].value = '800';
    inputs[2].dispatchEvent(new Event('input'));
    expect(fixture.componentInstance.design().cluePoints).toEqual({ 2: '800' });
  });
});
