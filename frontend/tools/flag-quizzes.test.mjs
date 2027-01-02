// The ready-made quizzes of flags that scripts/flags/quizzes.mjs made, see "Quizzes that come with
// the app" in docs/contracts/studio.md. The folders are beside this one, also in the container of
// the tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { quizzes } from '../../scripts/flags/quizzes.mjs';

const resources = new URL('../../backend/src/main/resources/', import.meta.url);
const alikeFile = new URL('../../scripts/flags/alike.json', import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, resources)));

const facts = json('map/facts.json');
const names = new Map(
  json('map/countries.json').objects.areas.geometries.map((area) => [area.id, area.properties]),
);
const countryOf = new Map(json('flags.json').map((flag) => [flag.file, flag.country]));
const alike = JSON.parse(readFileSync(alikeFile));

const CONTINENTS = ['africa', 'asia', 'europe', 'north-america', 'south-america', 'oceania'].map(
  (continent) => {
    const quiz = json(`ready-quizzes/${continent}-flags.json`);
    const idOf = (language, name) =>
      [...names].find(([id, area]) => facts[id]?.state && area[language] === name)?.[0];
    const questions = quiz.questions.map((question) => {
      const [[text], [flag], [answers]] = question.design.rows;
      const ask = question.design.asks[0];
      const options = answers.blocks.map((block) => idOf('en', block.text.en));
      return {
        question,
        text: text.blocks[0].text,
        country: countryOf.get(flag.blocks[0].file),
        blocks: answers.blocks,
        options,
        letter: ask.blocks.indexOf(ask.right[0]),
      };
    });
    return { continent, quiz, questions };
  },
);

const island = (id) => Boolean(facts[id].island);
const members = (continent) =>
  Object.keys(facts).filter((id) => facts[id].state && facts[id].continents.includes(continent));

test('the script makes the files as they are', () => {
  for (const [name, text] of Object.entries(quizzes(resources, alikeFile))) {
    assert.equal(readFileSync(new URL(`ready-quizzes/${name}`, resources), 'utf8'), text, name);
  }
});

test('the groups of alike flags hold states, and those that were decided first', () => {
  for (const id of alike.flat()) {
    assert.ok(facts[id]?.state, id);
  }
  const decided = `AD MD RO TD; ID MC PL SG; CI IE IT MX; HR LU NL PY RS RU SI SK; BG HU IR IT TJ;
    DK IS NO; AU FJ NZ TV; BJ CM GN ML SN; CO EC VE; AR GT HN NI SV; EG IQ SD SY YE;
    AE JO KW PS SD; BH QA; AT LB LV; IN NE; TN TR; CN KG VN; LR MY US; BD JP PW; BO ET GH;
    KN NA TT TZ; BE DE; KE MW SS; FM SO; HT LI; MH NR`;
  for (const group of decided.split(';').map((ids) => ids.trim().split(/\s+/))) {
    assert.ok(
      alike.some((each) => group.every((id) => each.includes(id))),
      group.join(' '),
    );
  }
});

test('each country of the continent is asked once, with its flag', () => {
  for (const { continent, questions } of CONTINENTS) {
    assert.deepEqual(
      questions.map((question) => question.country).sort(),
      members(continent).sort(),
      continent,
    );
  }
});

test('each question has four different countries of the continent, one of them right', () => {
  for (const { continent, questions } of CONTINENTS) {
    for (const { question, country, options, letter } of questions) {
      assert.equal(options.length, 4, country);
      assert.equal(new Set(options).size, 4, country);
      assert.ok(
        options.every((id) => members(continent).includes(id)),
        country,
      );
      assert.equal(question.design.asks.length, 1, country);
      assert.equal(question.design.asks[0].pick, 'one', country);
      assert.equal(question.design.asks[0].right.length, 1, country);
      assert.equal(options[letter], country);
    }
  }
});

test('no two of the four have flags that look alike', () => {
  for (const { questions } of CONTINENTS) {
    for (const { country, options } of questions) {
      for (const group of alike) {
        assert.ok(options.filter((id) => group.includes(id)).length < 2, `${country}: ${group}`);
      }
    }
  }
});

test('only a small island country has such among the others, and none stands alone', () => {
  for (const { continent, questions } of CONTINENTS) {
    const islands = members(continent).filter(island).length;
    for (const { question, country, options } of questions) {
      assert.equal(Boolean(question.smallIsland), island(country), country);
      const among = options.filter(island).length;
      if (!island(country)) {
        assert.equal(among, 0, country);
      } else if (islands >= 4) {
        assert.equal(among, 4, country);
      }
    }
  }
});

test('the right answer is as often at each letter, with and without small islands', () => {
  for (const { continent, questions } of CONTINENTS) {
    for (const asked of [questions, questions.filter((q) => !q.question.smallIsland)]) {
      const counts = [0, 1, 2, 3].map((letter) => asked.filter((q) => q.letter === letter).length);
      assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `${continent}: ${counts}`);
    }
  }
});

test('neither questions nor options are in the order of the alphabet', () => {
  for (const language of ['sv', 'en']) {
    const sorted = (ids) => {
      const named = ids.map((id) => names.get(id)[language]);
      return named.join() === [...named].sort((a, b) => a.localeCompare(b, language)).join();
    };
    for (const { continent, questions } of CONTINENTS) {
      assert.ok(!sorted(questions.map((q) => q.country)), continent);
      // By chance, one in 24 is.
      const inOrder = questions.filter((q) => sorted(q.options)).length;
      assert.ok(inOrder <= questions.length / 4, `${continent}: ${inOrder}`);
    }
  }
});

test('the names are those of the map, and nothing else tells the country', () => {
  for (const { quiz, questions } of CONTINENTS) {
    assert.equal(quiz.timing, 'speed');
    for (const { question, text, blocks, options } of questions) {
      assert.deepEqual(
        [question.timeLimitSeconds, question.readingTimeSeconds, question.maxPoints],
        [20, 3, 1000],
      );
      assert.deepEqual(text, {
        sv: 'Vilket lands flagga är det här?',
        en: 'Which country has this flag?',
      });
      blocks.forEach((block, i) => {
        const { sv, en } = names.get(options[i]);
        assert.deepEqual(block, { id: `b${i + 3}`, block: 'text', text: { sv, en } });
      });
      const [, [flag]] = question.design.rows;
      assert.deepEqual(Object.keys(flag.blocks[0]), ['id', 'block', 'file']);
      assert.equal(flag.blocks[0].id, 'b2');
    }
  }
});
