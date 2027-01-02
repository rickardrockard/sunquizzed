import { describe, expect, it } from 'vitest';
import { Design } from '../../game/design/design';
import { Target } from '../../map/map';
import { Question } from '../quiz-api';
import { MAX_STEPS, stepsOf, turnOn } from './clues';
import {
  Expand,
  Model,
  askedMaps,
  blocks,
  canOpen,
  drags,
  emptyModel,
  fields,
  fromDesign,
  groups,
  newArea,
  newBlock,
  rightOf,
  scales,
  todo,
} from './model';
import { bodyOf, settingsOf } from './studio-page';

/**
 * Every question that the studio can build must open again as it was saved. The starts are read
 * from the server's own files, so that a new built-in type or ready-made quiz is tried by itself.
 */

interface Node {
  cwd(): string;
  getBuiltinModule(name: 'node:fs'): {
    readdirSync(path: string): string[];
    readFileSync(path: string, encoding: 'utf8'): string;
  };
}
const node = (globalThis as unknown as { process: Node }).process;
const files = node.getBuiltinModule('node:fs');
const resources = `${node.cwd()}/../backend/src/main/resources`;
const read = (folder: string) =>
  files
    .readdirSync(`${resources}/${folder}`)
    .map((name) => files.readFileSync(`${resources}/${folder}/${name}`, 'utf8'));

/** The designs of the built-in types, as the migrations add them. */
const types = read('db/migration').flatMap((sql) =>
  [...sql.matchAll(/'(\{"rows":.*\})'/g)].map(([, json]) => JSON.parse(json) as Design),
);

/** The ready-made questions, with their texts in English. */
const ready = read('ready-quizzes').flatMap((json) =>
  (
    JSON.parse(json, (_, value: unknown) =>
      value && typeof value === 'object' && 'en' in value && 'sv' in value ? value.en : value,
    ) as { questions: Question[] }
  ).questions.map((question) => question.design!),
);

const NAMED: Target[] = [{ area: 'se' }, { area: 'no' }];
const expand: Expand = (map) => (map.set ? NAMED : (map.marks ?? []));

/** Writes all that a host would have to, whatever blocks there are. */
function fill(model: Model): void {
  blocks(model).forEach((block, i) => {
    if (block.block === 'text') {
      block.text ||= `Text ${i}`;
    } else if (block.block === 'media') {
      block.file ||= `${i}.${block.kind === 'flag' ? 'webp' : block.kind ? 'm4a' : 'jpg'}`;
    }
  });
  for (const { map, ask } of askedMaps(model)) {
    if (ask!.do === 'pin') {
      ask!.right ??= { lat: 59.3, lon: 18.1, name: 'Stockholm' };
    } else if (!expand(map!).length) {
      map!.marks = NAMED;
    }
  }
  for (const { field } of fields(model)) {
    field!.texts ||= 'Oslo';
    field!.value ||= '1969';
    if (field!.list === 'own') {
      field!.own ||= 'Oslo\nBergen';
      field!.items = ['Oslo'];
    } else if (!field!.items.length) {
      field!.items = ['se'];
    }
  }
  for (const { scale, things } of scales(model)) {
    scale.low ||= scale.words ? 'First' : '';
    scale.high ||= scale.words ? 'Last' : '';
    things.forEach((thing, i) => (thing.value ||= String(Number(scale.min) + i + 1)));
  }
  for (const { drag, things, goals } of drags(model)) {
    if (drag.kind === 'sort') {
      things.forEach((thing, i) => (thing.to ||= goals[i % goals.length].id));
    }
  }
  for (const group of groups(model)) {
    if (!rightOf(model, group).length) {
      model.right.push(group.blocks[0].id);
    }
  }
}

/** Two texts that come later, and a layer of each map, with points of the host's own. */
function withClues(model: Model): Model {
  if (!model.clues) {
    const later = [2, 3].map((step) => ({ ...newBlock('text', `Clue ${step}`), step }));
    model.rows.unshift([newArea(later)]);
    turnOn(model);
  }
  for (const { map } of blocks(model)) {
    if (map) {
      map.layers = [...new Set([...(map.layers ?? []), 'borders'])];
      map.layerSteps = { borders: Math.min(2, MAX_STEPS) };
    }
  }
  model.cluePoints = { 2: '600', 3: '150' };
  return model;
}

function reopens(model: Model): Design {
  fill(model);
  expect(todo(model, 750, expand, 'en')).toBeNull();
  const settings = {
    timing: 'speed' as const,
    timeLimitSeconds: '45',
    readingTimeSeconds: '4',
    maxPoints: '750',
    minusWrong: '0',
    minusMissed: '0',
  };
  const saved = bodyOf(model, settings, expand, 'en');
  // The server adds the sizes of the pictures.
  const stored = JSON.parse(JSON.stringify({ id: 'one', ...saved })) as Question;
  for (const block of stored.design!.rows.flat().flatMap((area) => area.blocks)) {
    if (block.block === 'media' && !block.kind) {
      Object.assign(block, { width: 4, height: 3 });
    }
  }
  expect(canOpen(stored.design!)).toBe(true);
  const again = bodyOf(fromDesign(stored.design!), settingsOf(stored), expand, 'en');
  expect(again).toEqual(saved);
  return saved.design;
}

const starts: [string, () => Model][] = [
  [
    'a sound in three parts',
    () => {
      const model = fromDesign(types[0], { copy: true });
      const parts = [
        { from: '0', to: '0:10' },
        { from: '1:02.25', to: '1:15' },
        { from: '3:00', to: '3:10' },
      ];
      const sound = { ...newBlock('media'), kind: 'sound' as const, file: 'song.m4a', parts };
      model.rows.unshift([newArea([sound])]);
      return model;
    },
  ],
  ...[...types, ...ready].map((design, i): [string, () => Model] => [
    `${i}: ${design.asks.map((ask) => ask.do).join(' and ')}`,
    () => fromDesign(design, { copy: true }),
  ]),
  [
    'three groups, one of them in two columns',
    () => {
      const model = emptyModel();
      const picture = () => newBlock('media');
      const [first, second] = [
        newArea([newBlock('text'), newBlock('text')], true),
        newArea([newBlock('text'), newBlock('text')], true),
      ];
      second.group = first.group;
      model.rows = [
        [newArea([newBlock('text', 'Which country?')])],
        [first, second],
        [newArea([newBlock('text', 'Which capital?')])],
        [newArea([newBlock('text'), newBlock('text')], true)],
        [newArea([picture(), picture(), picture()], true)],
      ];
      return model;
    },
  ],
  [
    'an empty question with a map and a field',
    () => {
      const model = emptyModel();
      model.rows[0][0].answers = true;
      model.rows[0][0].blocks = [newBlock('map')];
      model.rows.push([newArea([newBlock('field')])]);
      return model;
    },
  ],
];

describe('A question of the studio that is saved', () => {
  it('has the server’s starts to try', () => {
    expect(types.length).toBeGreaterThanOrEqual(10);
    expect(ready.length).toBeGreaterThanOrEqual(9);
  });

  it.each(starts)('opens as it was, from start %s', (_, start) => {
    reopens(start());
  });

  it.each(starts)('opens as it was with clues, from start %s', (_, start) => {
    const design = reopens(withClues(start()));
    expect(stepsOf(design)).toBeGreaterThan(1);
    expect(design.stepPoints!.length).toBe(stepsOf(design) - 1);
  });
});
