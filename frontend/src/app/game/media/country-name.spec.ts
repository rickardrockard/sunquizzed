import { countryName } from './country-name';

// As press.spec.ts: the map's files and the flags are the backend's.
const node = (
  globalThis as unknown as {
    process: {
      cwd(): string;
      getBuiltinModule(name: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string };
    };
  }
).process;
const read = (file: string) =>
  JSON.parse(
    node
      .getBuiltinModule('node:fs')
      .readFileSync(`${node.cwd()}/../backend/src/main/resources/${file}`, 'utf8'),
  );

interface Countries {
  objects: { areas: { geometries: { id: string; properties: { sv: string; en: string } }[] } };
}

describe('the name of a country with a flag', () => {
  const flags = (read('flags.json') as { country: string }[]).map(({ country }) => country);
  const map = new Map(
    (read('map/countries.json') as Countries).objects.areas.geometries.map(({ id, properties }) => [
      id,
      properties,
    ]),
  );

  it.each(['sv', 'en'] as const)("is the map's, for all 197 in %s", (language) => {
    expect(flags).toHaveLength(197);
    expect(flags.map((id) => [id, countryName(id, language)])).toEqual(
      flags.map((id) => [id, map.get(id)![language]]),
    );
  });
});
