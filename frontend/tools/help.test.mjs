// The help texts: the same in every language, each in one subject and opened somewhere, and every
// name that they quote is one that the interface shows.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const app = join(import.meta.dirname, '../src/app');
const read = (path) => JSON.parse(readFileSync(join(import.meta.dirname, '..', path), 'utf8'));
const help = { sv: read('src/app/help/help.sv.json'), en: read('src/app/help/help.en.json') };
const QUOTED = { sv: /”([^”]+)”/g, en: /“([^”]+)”/g };

const { SUBJECTS, MANUAL_ONLY } = await import(
  `data:text/javascript,${encodeURIComponent(
    ts.transpileModule(readFileSync(join(app, 'help/subjects.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext },
    }).outputText,
  )}`
);

/** Every file under src/app with a name that the pattern matches. */
const files = (pattern) =>
  readdirSync(app, { recursive: true })
    .filter((file) => pattern.test(file))
    .map((file) => join(app, file));

function strings(tree) {
  return typeof tree === 'string' ? [tree] : Object.values(tree).flatMap(strings);
}

/** What the interface can show in a language. */
function interfaceTexts(language) {
  const all = strings(read(`public/i18n/${language}.json`));
  if (language === 'en') {
    for (const file of files(/\.en\.json$/)) {
      if (!file.endsWith('help.en.json')) {
        all.push(...strings(JSON.parse(readFileSync(file, 'utf8'))));
      }
    }
  }
  return new Set(all);
}

/** How many paragraphs a text has, and how many points in each of its lists. */
const shape = ({ text, whenGoogle = [] }) => [
  ...text.map((part) => (Array.isArray(part) ? part.length : 'paragraph')),
  `google ${whenGoogle.length}`,
];

test('both languages have the same texts, with as many paragraphs and points', () => {
  assert.deepEqual(Object.keys(help.sv).sort(), Object.keys(help.en).sort());
  for (const [id, text] of Object.entries(help.en)) {
    assert.deepEqual(shape(help.sv[id]), shape(text), id);
  }
});

test('each text is in exactly one subject', () => {
  const placed = SUBJECTS.flatMap((subject) => subject.topics);
  assert.deepEqual([...placed].sort(), Object.keys(help.en).sort());
});

test('each text is opened by a question mark, or is only for the manual', () => {
  const source = files(/(?<!\.spec)\.(ts|html)$/)
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');
  const opened = new Set(
    [...source.matchAll(/<app-help(?:-dialog)?\b[^>]*?\btopic="([\w-]+)"/g)].map(
      (found) => found[1],
    ),
  );
  const unopened = Object.keys(help.en).filter((id) => !opened.has(id));
  assert.deepEqual(unopened.sort(), [...MANUAL_ONLY].sort());
});

test('every quoted name is a text of the interface in that language', () => {
  for (const [language, texts] of Object.entries(help)) {
    const names = interfaceTexts(language);
    const unknown = Object.entries(texts).flatMap(([id, text]) =>
      [...strings(text).join('\n').matchAll(QUOTED[language])]
        .filter(([, name]) => !names.has(name))
        .map(([, name]) => `${id}: ${name}`),
    );
    assert.deepEqual(unknown, [], language);
  }
});
