// Every text exists in every language, is used, and takes the same parameters.
import { TmplAstRecursiveVisitor, parseTemplate, tmplAstVisitAll } from '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const root = join(import.meta.dirname, '..');

function flatten(tree, prefix = '') {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[prefix + key, value]] : flatten(value, `${prefix}${key}.`),
  );
}

const languages = Object.fromEntries(
  readdirSync(join(root, 'public/i18n'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => [
      file.replace('.json', ''),
      new Map(flatten(JSON.parse(readFileSync(join(root, 'public/i18n', file), 'utf8')))),
    ]),
);
// The English texts of pages that are fetched apart lie beside them, so that they are too.
for (const file of readdirSync(join(root, 'src/app'), { recursive: true })) {
  // The help texts are not texts of the interface: see help.test.mjs.
  if (file.endsWith('.en.json') && !file.endsWith('help.en.json')) {
    const texts = JSON.parse(readFileSync(join(root, 'src/app', file), 'utf8'));
    for (const [key, text] of flatten(texts)) {
      assert.ok(!languages.en.has(key), `${key} is in two English files`);
      languages.en.set(key, text);
    }
  }
}
const english = languages.en;

const files = new Map(
  readdirSync(join(root, 'src/app'), { recursive: true })
    .filter((file) => /\.(ts|html)$/.test(file) && !/\.spec\.ts$|^testing\//.test(file))
    .map((file) => [file, readFileSync(join(root, 'src/app', file), 'utf8')]),
);
const source = [...files.values()]
  .join('\n')
  // A binding to a property, such as [class.removed]="player.removed", is not a key.
  .replace(/[\])]="[\w.]+"/g, '');

/** The strings in a piece of code, without their quotes. */
const quoted = (code) => [...code.matchAll(/'([\w-]+)'/g)].map((match) => match[1]);
/** What the pattern's group matches in a file; a test fails if the code no longer looks so. */
function part(file, pattern) {
  const found = files.get(file).match(pattern);
  assert.ok(found, `${file} has no ${pattern} any more`);
  return found[1];
}

const set = (name) =>
  quoted(part('api/problem.ts', new RegExp(`const ${name} = new Set\\(([^)]*)`)));
const each = (prefix, names, suffixes = ['']) =>
  names.flatMap((name) => suffixes.map((suffix) => `${prefix}${name}${suffix}`));

const hostViews = quoted(part('host/host-game.ts', /type View =([^;]*);/));
// The host's views that are a page of one column; the others are on the stage.
const hostAlone = quoted(part('host/host-game.html', /^@if \((view\(\) === [^{]*)\{/));
const playerViews = quoted(part('play/player.ts', /type View =([^;]*);/));
// The player's views with a template of their own; the others have a title and a text.
const playerOwn = [
  ...quoted(part('play/player.ts', /@if \(view\(\) === ('\w+')/)),
  ...[
    ...files
      .get('play/player.ts')
      .split('@default {')[0]
      .matchAll(/@case \('(\w+)'\)/g),
  ].map((match) => match[1]),
];
const verdicts = [
  ...part('play/player-result.ts', /const ICONS = \{([^}]*)\}/).matchAll(/(\w+):/g),
];
const joinFields = quoted(part('play/join-form.ts', /field: ('pin'[^;]*);/));

/**
 * The keys that the code puts together, each with the piece of code that does it. A piece that is
 * gone fails the test, so that its keys do not count as used for ever. The names that go into the
 * keys are read from the code.
 */
const composed = [
  ["problem(code, code === 'internal_error'", each('errors.', set('CODES'))],
  [
    '`errors.${key}`',
    each(
      'errors.',
      [...files.get('api/problem.ts').matchAll(/return problem\((.*)\);/g)].flatMap((match) =>
        quoted(match[1]),
      ),
    ),
  ],
  ['`errors.field.${', each('errors.field.', set('FIELD_CODES'))],
  ["'trial.' + side", each('trial.', ['phone', 'screen'])],
  ["'host.' + view() + '.title'", each('host.', hostAlone, ['.title', '.text'])],
  [
    "'host.screen.' + view()",
    each(
      'host.screen.',
      // Nothing is said of the screen while the question is read.
      hostViews.filter((view) => !['lobby', 'reading', ...hostAlone].includes(view)),
    ),
  ],
  [
    "'player.' + view() + '.title'",
    each(
      'player.',
      playerViews.filter((view) => !playerOwn.includes(view)),
      ['.title', '.text'],
    ),
  ],
  [
    "'editor.playback.' + ",
    each('editor.playback.', quoted(part('quizzes/quiz-api.ts', /const PLAYBACKS = \[([^\]]*)\]/))),
  ],
  [
    "'editor.timing.' + ",
    each('editor.timing.', quoted(part('game/game-state.ts', /const TIMINGS = \[([^\]]*)\]/))),
  ],
  [
    '`editor.pointsChange.${',
    ['toOne', 'toOneOne', 'toMany', 'toManyOne'].map((way) => `editor.pointsChange.${way}`),
  ],
  [
    "'result.' + this.verdict()",
    each(
      'result.',
      verdicts.map((match) => match[1]),
    ),
  ],
  ['`join.${name}Missing`', each('join.', joinFields, ['Missing'])],
  [
    "'history.' + kind() + 'Empty'",
    each('history.', quoted(part('history/history-api.ts', /type Kind =([^;]*);/)), [
      'Empty',
      'EmptyHint',
    ]),
  ],
  [
    "'myGames.' + game.role",
    each('myGames.', quoted(part('game/game-state.ts', /type Role =([^;]*);/))),
  ],
  [
    "'studio.' + what + ",
    each('studio.', quoted(part('quizzes/studio/areas.ts', /type What =([^;]*);/)), [
      'Up',
      'Remove',
    ]),
  ],
  ["'studio.scale.' + end", each('studio.scale.', ['min', 'max', 'low', 'high'])],
  ["'studio.scale.' + rule + 'Rule'", each('studio.scale.', ['near', 'order'], ['Rule'])],
  [
    "'studio.playable.' + end",
    each('studio.playable.', ['from', 'to', 'fromEarlier', 'toEarlier', 'fromLater', 'toLater']),
  ],
  [
    "'studio.points.' + ",
    each(
      'studio.points.',
      quoted(part('quizzes/studio/studio-page.ts', /minusSettings = \[([^\]]*)\]/)),
    ),
  ],
  [
    "'studio.set.' + what",
    each('studio.set.', quoted(part('quizzes/studio/map-panel.html', /what of \[([^\]]*)\]/)), [
      '',
      'Of',
    ]),
  ],
  ["'studio.points.how.' + how", each('studio.points.how.', ['each', 'asks', 'count'])],
  ["'studio.points.not.' + why", each('studio.points.not.', ['onePart', 'clues', 'tooMany'])],
  [
    "'studio.points.ask.' + ask.kind",
    each('studio.points.ask.', ['click', 'pin', 'name', 'type', 'place', 'pairs', 'sort']),
  ],
  ['`worth.${', each('worth.', ['type', 'click', 'pin', 'name', 'place', 'drag', 'sort'])],
  [
    "'studio.field.' + how",
    each('studio.field.', quoted(part('quizzes/studio/field-panel.ts', /hows = \[([^\]]*)\]/))),
  ],
  [
    "'studio.field.of.' + list",
    each('studio.field.of.', quoted(part('quizzes/studio/field-panel.ts', /list of \[([^\]]*)\]/))),
  ],
  [
    '`studio.shape.${',
    each('studio.shape.', quoted(part('quizzes/studio/model.ts', /key:(\s*\|?\s*'text'[^;]*);/)), [
      '',
      's',
    ]),
  ],
  [
    "'studio.tab.' + ",
    each('studio.tab.', quoted(part('quizzes/studio/studio-page.html', /name of \[([^\]]*)\]/))),
  ],
];

/** Keys with a part that the data or the language decides. */
const open = [
  ["'questionType.' + ", /^questionType\./],
  ['`ordinal.${', /^ordinal\./],
  ["'studio.about.' + ", /^studio\.about\./],
];

const namespaces = [...new Set([...english.keys()].map((key) => key.split('.')[0]))];
const literal = new RegExp(`['"\`]((?:${namespaces.join('|')})(?:\\.[\\w-]+)+)['"\`]`, 'g');
const written = new Set([...source.matchAll(literal)].map((match) => match[1]));

test('the code puts keys together as this test expects', () => {
  for (const [piece] of [...composed, ...open]) {
    assert.ok(source.includes(piece), `not in the code any more: ${piece}`);
  }
});

test('every key that the code asks for exists', () => {
  const asked = [...written, ...composed.flatMap(([, keys]) => keys)];
  assert.deepEqual(
    asked.filter((key) => !english.has(key)),
    [],
  );
});

test('every text is used', () => {
  const used = new Set([...written, ...composed.flatMap(([, keys]) => keys)]);
  assert.deepEqual(
    [...english.keys()].filter((key) => !used.has(key) && !open.some(([, of]) => of.test(key))),
    [],
  );
});

const parameters = (text) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((match) => match[1]).sort();
// Which places have a word of their own differs between languages.
const ordinals = (language) =>
  new Intl.PluralRules(language, { type: 'ordinal' })
    .resolvedOptions()
    .pluralCategories.map((category) => `ordinal.${category}`);

for (const [language, texts] of Object.entries(languages)) {
  test(`${language} has the same texts as English, with the same parameters`, () => {
    const expected = [...english.keys()].filter((key) => !key.startsWith('ordinal.'));
    assert.deepEqual([...texts.keys()].sort(), [...expected, ...ordinals(language)].sort());
    for (const [key, text] of texts) {
      const other = english.get(key) ?? english.get('ordinal.other');
      assert.deepEqual(parameters(text), parameters(other), key);
      assert.ok(text.trim(), `${key} is empty`);
    }
  });
}

/** The templates: the .html files, and those written in a component. */
function templates() {
  return [...files].flatMap(([file, text]) => {
    if (file.endsWith('.html')) {
      return [[file, text]];
    }
    const found = [];
    const visit = (node) => {
      if (ts.isPropertyAssignment(node) && node.name.getText() === 'template') {
        found.push([file, node.initializer.text]);
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    return found;
  });
}

/** What a template shows or has read out as it stands, rather than from a key. */
function writtenIn(file, template) {
  const found = [];
  const add = (text) => {
    if (/\p{L}/u.test(text)) {
      found.push(`${file}: ${text.trim()}`);
    }
  };
  const read = [
    'alt',
    'aria-description',
    'aria-label',
    'aria-roledescription',
    'placeholder',
    'title',
  ];
  class Visitor extends TmplAstRecursiveVisitor {
    visitElement(element) {
      element.attributes
        .filter((attribute) => read.includes(attribute.name))
        .forEach((attribute) => add(attribute.value));
      super.visitElement(element);
    }
    visitText(node) {
      add(node.value);
    }
    visitBoundText(node) {
      add(node.value.ast.strings.join(' '));
    }
  }
  const parsed = parseTemplate(template, file);
  assert.equal(parsed.errors, null, file);
  tmplAstVisitAll(new Visitor(), parsed.nodes);
  return found;
}

test('no template has a text of its own', () => {
  const all = templates();
  assert.ok(all.length > 20);
  assert.deepEqual(
    all.flatMap(([file, template]) => writtenIn(file, template)),
    [],
  );
  assert.equal(
    writtenIn('probe', '<p title="Tip">Hello {{ name }} there</p>@if (a) {<b>x</b>}').length,
    3,
  );
});

// Chosen after the final test of M13: the studio tells the host what to do, a gap in the clues is
// said plainly, and the big screen, which many read, speaks to none of them.
test('Swedish keeps the wording that was chosen', () => {
  const sv = JSON.parse(readFileSync(new URL('../public/i18n/sv.json', import.meta.url), 'utf8'));
  assert.match(sv.studio.field.textsSay, /Bedöm andra svar/);
  assert.equal(sv.studio.todo.clueGap, 'Någon ledtråd före den sista visar inget nytt.');
  assert.equal(sv.game.answersComing, 'Snart går det att svara…');
});
