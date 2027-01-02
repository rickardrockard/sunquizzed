// Makes the ready-made quizzes of flags, one for each continent, see "Quizzes that come with the
// app" in docs/contracts/studio.md. Run it as "node scripts/flags/quizzes.mjs" after a change to
// what it reads, and commit what it made. The same input gives the same files: what is drawn comes
// from a seed of its own for each continent.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SEED = 'flags-1';
const CONTINENTS = {
  africa: { sv: 'Afrikas flaggor', en: 'Flags of Africa' },
  asia: { sv: 'Asiens flaggor', en: 'Flags of Asia' },
  europe: { sv: 'Europas flaggor', en: 'Flags of Europe' },
  'north-america': { sv: 'Nordamerikas flaggor', en: 'Flags of North America' },
  'south-america': { sv: 'Sydamerikas flaggor', en: 'Flags of South America' },
  oceania: { sv: 'Oceaniens flaggor', en: 'Flags of Oceania' },
};
const QUESTION = { sv: 'Vilket lands flagga är det här?', en: 'Which country has this flag?' };

/** Numbers from 0 to 1 that depend on the text alone (mulberry32, seeded by FNV-1a). */
function random(text) {
  let state = 2166136261;
  for (const char of text) {
    state = Math.imul(state ^ char.codePointAt(0), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, next) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * The letter of the right answer of each question, as often each as the number allows, both over all
 * questions and over those that are left without the small island countries.
 */
function letters(islands, next) {
  const others = islands.filter((island) => !island).length;
  const cycle = shuffled([0, 1, 2, 3], next);
  const all = islands.map((_, i) => cycle[i % 4]);
  const first = shuffled(all.slice(0, others), next);
  const rest = shuffled(all.slice(others), next);
  return islands.map((island) => (island ? rest : first).pop());
}

function questions(continent, { facts, names, flags, alike }) {
  const next = random(`${SEED}:${continent}`);
  const members = Object.keys(facts)
    .filter((id) => facts[id].state && facts[id].continents.includes(continent))
    .sort();
  const island = (id) => Boolean(facts[id].island);
  const clash = (a, b) => alike.some((group) => group.includes(a) && group.includes(b));
  const order = shuffled(members, next);
  const right = letters(order.map(island), next);

  return order.map((country, number) => {
    let pool = shuffled(
      members.filter((id) => id !== country && (island(country) || !island(id))),
      next,
    );
    if (island(country)) {
      // Small island countries first: one that stood alone among others would be the answer.
      pool = [...pool.filter(island), ...pool.filter((id) => !island(id))];
    }
    const others = [];
    for (const id of pool) {
      if (others.length < 3 && [country, ...others].every((taken) => !clash(taken, id))) {
        others.push(id);
      }
    }
    if (others.length < 3) {
      throw new Error(`${continent}: too few other countries for ${country}`);
    }
    const options = shuffled(others, next);
    options.splice(right[number], 0, country);
    const blocks = options.map((id, i) => ({
      id: `b${i + 3}`,
      block: 'text',
      text: { sv: names[id].sv, en: names[id].en },
    }));
    // Ids say nothing of the country: players see them.
    return {
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      ...(island(country) && { smallIsland: true }),
      design: {
        rows: [
          [{ id: 'a1', blocks: [{ id: 'b1', block: 'text', text: QUESTION }] }],
          [{ id: 'a2', blocks: [{ id: 'b2', block: 'media', file: flags[country] }] }],
          [{ id: 'a3', blocks }],
        ],
        asks: [
          {
            id: 'k1',
            do: 'click',
            blocks: blocks.map((block) => block.id),
            pick: 'one',
            right: [blocks[right[number]].id],
          },
        ],
      },
    };
  });
}

/** The text of each file, by its name in ready-quizzes/. */
export function quizzes(resources, alikeFile) {
  const json = (url) => JSON.parse(readFileSync(url));
  const data = {
    facts: json(new URL('map/facts.json', resources)),
    names: Object.fromEntries(
      json(new URL('map/countries.json', resources)).objects.areas.geometries.map((area) => [
        area.id,
        area.properties,
      ]),
    ),
    flags: Object.fromEntries(
      json(new URL('flags.json', resources)).map((flag) => [flag.country, flag.file]),
    ),
    alike: json(alikeFile),
  };
  return Object.fromEntries(
    Object.entries(CONTINENTS).map(([continent, title]) => {
      // A question on each line.
      const lines = questions(continent, data).map((question) => JSON.stringify(question));
      return [
        `${continent}-flags.json`,
        `{"title":${JSON.stringify(title)},"timing":"speed","questions":[\n${lines.join(',\n')}\n]}\n`,
      ];
    }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const resources = new URL('../../backend/src/main/resources/', import.meta.url);
  for (const [name, text] of Object.entries(
    quizzes(resources, new URL('alike.json', import.meta.url)),
  )) {
    writeFileSync(new URL(`ready-quizzes/${name}`, resources), text);
  }
}
