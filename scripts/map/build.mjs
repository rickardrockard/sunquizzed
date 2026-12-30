// build.mjs <sources> <out> <mapshaper>: see build.sh. The format of the files is in README.md.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const [sources, out, mapshaper] = process.argv.slice(2);
const corrections = JSON.parse(readFileSync(new URL('corrections.json', import.meta.url)));
const work = '/tmp/work';
mkdirSync(`${work}/regions`, { recursive: true });

const load = (name) => JSON.parse(readFileSync(`${sources}/${name}.geojson`)).features;
const fail = (message) => {
  console.error(`map: ${message}`);
  process.exit(1);
};
const round = (value, decimals) => Number(value.toFixed(decimals));
const polygons = (geometry) =>
  geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
const multi = (coordinates) => ({ type: 'MultiPolygon', coordinates });
const feature = (properties, geometry) => ({ type: 'Feature', properties, geometry });

/** A name correction must still find what it corrects. */
function correct(list, things) {
  for (const { id, was, ...names } of list) {
    const found = things.filter(
      (thing) =>
        (id === undefined || thing.id === id) &&
        Object.entries(was).every(([field, value]) => thing[field] === value),
    );
    if (!found.length) fail(`no ${id ?? 'thing'} is called ${JSON.stringify(was)} any more`);
    for (const thing of found) Object.assign(thing, names);
  }
}

// Countries: 1:50m. The small ones have too few points there for a pin, and come from 1:10m.
const SMALL_KM2 = 1500;
function km2(geometry) {
  let sum = 0;
  for (const [ring] of polygons(geometry)) {
    let twice = 0;
    for (let i = 1; i < ring.length; i++) {
      twice += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
    }
    sum += (Math.abs(twice) / 2) * 111.2 ** 2 * Math.cos((ring[0][1] * Math.PI) / 180);
  }
  return sum;
}
const tenMetres = new Map(load('ne_10m_admin_0_countries').map((f) => [f.properties.ADM0_A3, f]));
const sourceCountries = load('ne_50m_admin_0_countries');
// Gibraltar is not at 1:50m at all.
sourceCountries.push(tenMetres.get('GIB') ?? fail('no GIB'));
const fiftyMetres = new Map();
for (const f of sourceCountries) {
  const a3 = f.properties.ADM0_A3;
  fiftyMetres.set(a3, f.geometry);
  const small = km2(f.geometry) < SMALL_KM2 && !corrections.keepFiftyMetres.includes(a3);
  if (small && tenMetres.has(a3)) f.geometry = tenMetres.get(a3).geometry;
  // Where Natural Earth is wrong at both scales.
  if (corrections.outlines[a3]) f.geometry = multi([[corrections.outlines[a3]]]);
}
const countries = new Map(
  sourceCountries.map((f) => {
    const p = f.properties;
    const a3 = p.ADM0_A3;
    return [
      a3,
      {
        id: corrections.countryIds[a3] ?? p.ISO_A2_EH,
        sv: p.NAME_SV || p.NAME,
        en: p.NAME_EN || p.NAME,
        at: [round(p.LABEL_X, 2), round(p.LABEL_Y, 2)],
        rank: p.LABELRANK,
        continent: p.CONTINENT.toLowerCase().replace(' ', '-'),
        names: [p.NAME, p.NAME_LONG, p.NAME_CIAWF, ...(p.NAME_ALT?.split('|') ?? [])],
        polygons: polygons(f.geometry),
      },
    ];
  }),
);
const country = (a3) => countries.get(a3) ?? fail(`no country ${a3}`);
Object.keys(corrections.countryIds).forEach(country);

// A land border is where two countries have a point in common. Before an enclave changes what its
// neighbour shares with it.
const owners = new Map();
for (const [a3, geometry] of fiftyMetres) {
  for (const point of polygons(geometry).flat(2)) {
    const key = String(point);
    owners.set(key, (owners.get(key) ?? new Set()).add(corrections.countryMerges[a3] ?? a3));
  }
}
const bordering = new Set(
  [...owners.values()].filter((set) => set.size > 1).flatMap((set) => [...set]),
);
/** Which way a ring turns. */
const turn = (ring) =>
  Math.sign(
    ring.slice(1).reduce((sum, [x, y], i) => sum + (x - ring[i][0]) * (y + ring[i][1]), 0),
  );
// The hole around an enclave gets the enclave's new outline.
for (const [inner, outer] of Object.entries(corrections.enclaves)) {
  const [[before]] = polygons(fiftyMetres.get(inner) ?? fail(`no ${inner}`));
  const [x, y] = before[0];
  const holes = country(outer).polygons.flatMap((p) =>
    p.slice(1).map((ring, i) => ({ p, i: i + 1, ring })),
  );
  const hole =
    holes.find(({ ring }) => ring.some(([a, b]) => a === x && b === y)) ??
    fail(`${outer} has no hole around ${inner}`);
  const [[after]] = country(inner).polygons;
  hole.p[hole.i] = turn(after) === turn(hole.ring) ? after : after.toReversed();
}

const { crimea } = corrections;
const [west, south, east, north] = crimea.box;
const inCrimea = ([x, y]) => x > west && x < east && y > south && y < north;
const peninsula = country(crimea.from).polygons.filter((p) => p[0].every(inCrimea));
if (!peninsula.length) fail('Crimea is not where it was');
country(crimea.from).polygons = country(crimea.from).polygons.filter((p) => !peninsula.includes(p));
country(crimea.to).polygons.push(...peninsula);

const merged = new Map(Object.entries(corrections.countryMerges));
for (const [from, into] of merged) {
  country(from);
  country(into);
}
const kept = [...countries].filter(([a3]) => !merged.has(a3));
const ids = new Set();
for (const [a3, c] of kept) {
  if (!/^([A-Z]{2}|X~[A-Z]{3})$/.test(c.id)) fail(`${a3} has no id of its own: ${c.id}`);
  if (ids.has(c.id)) fail(`${a3} repeats the id ${c.id}`);
  ids.add(c.id);
}
correct(
  corrections.countries,
  kept.map(([, c]) => c),
);
// Those merged into another come last: dissolving keeps the values of the first.
const countryFeatures = [...countries]
  .sort(([a], [b]) => merged.has(a) - merged.has(b))
  .map(([a3, c]) => {
    const { id, sv, en, at, rank } = country(merged.get(a3) ?? a3);
    const properties = { id, sv, en, at, rank };
    return feature(properties, multi(c.polygons));
  });

// Facts about countries, which only the studio, the server and typed answers need.
const CONTINENTS = ['africa', 'asia', 'europe', 'north-america', 'south-america', 'oceania'];
const ISLAND_KM2 = 6000;
for (const name of ['states', 'continents', 'sides', 'also', 'capitals', 'capitalAlso']) {
  const named = Array.isArray(corrections[name]) ? corrections[name] : Object.keys(corrections[name]);
  const unknown = named.filter((id) => !ids.has(id));
  if (unknown.length) fail(`${name}: no country ${unknown}`);
}
const states = new Set(corrections.states);
const facts = Object.fromEntries(
  kept
    .map(([a3, c]) => {
      const continents =
        corrections.continents[c.id] ?? [c.continent].filter((each) => CONTINENTS.includes(each));
      const sides = corrections.sides[c.id];
      if (states.has(c.id) && !continents.length) fail(`${c.id} is on no continent`);
      if (sides && !continents.every((each) => sides.includes(each))) fail(`${c.id}: not a side`);
      const seen = new Set([c.sv, c.en].map((name) => name.toLowerCase()));
      // Not those turned around for a list, such as "Korea, South".
      const also = [...c.names, ...(corrections.also[c.id] ?? [])].filter(
        (name) => name && !name.includes(',') && !name.includes('.') &&
          !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase()),
      );
      const island =
        states.has(c.id) && !bordering.has(a3) &&
        [...fiftyMetres]
          .filter(([part]) => (merged.get(part) ?? part) === a3)
          .reduce((sum, [, geometry]) => sum + km2(geometry), 0) < ISLAND_KM2;
      return [
        c.id,
        {
          continents,
          ...(sides && { sides }),
          ...(states.has(c.id) && { state: true }),
          ...(island && { island: true }),
          ...(also.length && { also }),
          ...(corrections.capitalAlso[c.id] && { capitalAlso: corrections.capitalAlso[c.id] }),
        },
      ];
    })
    .sort(([a], [b]) => (a < b ? -1 : 1)),
);

// Groups of tiny islands get a line around them, and all inside it is the country.
const GROUP = { islands: 5, largestKm2: 500, spanKm: 200, clusterKm: 500, marginKm: 25 };
/** A position as km east and north of another, the short way round the globe. */
function kmFrom([lon0, lat0], [lon, lat]) {
  const east = ((((lon - lon0) % 360) + 540) % 360) - 180;
  return [east * 111.2 * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * 111.2];
}
const apart = (from, to) => Math.hypot(...kmFrom(from, to));
const near = (one, other, km) => one.some((a) => other.some((b) => apart(a, b) <= km));

/** Islands that are within reach of each other, directly or by others, belong together. */
function clusters(islands) {
  let found = [];
  for (const island of islands) {
    const reached = found.filter((c) => c.some((other) => near(island, other, GROUP.clusterKm)));
    found = [...found.filter((c) => !reached.includes(c)), [island, ...reached.flat()]];
  }
  return found;
}

/** The convex line that passes the margin outside all these positions. */
function around(positions) {
  const centre = positions[0];
  const points = positions
    .flatMap((position) => {
      const [x, y] = kmFrom(centre, position);
      return Array.from({ length: 16 }, (_, i) => [
        x + GROUP.marginKm * Math.cos((i * Math.PI) / 8),
        y + GROUP.marginKm * Math.sin((i * Math.PI) / 8),
      ]);
    })
    .sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  const half = (list) => {
    const line = [];
    for (const [x, y] of list) {
      while (line.length > 1) {
        const [[ax, ay], [bx, by]] = line.slice(-2);
        if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0) break;
        line.pop();
      }
      line.push([x, y]);
    }
    return line.slice(0, -1);
  };
  const hull = [...half(points), ...half(points.toReversed())];
  const scale = 111.2 * Math.cos((centre[1] * Math.PI) / 180);
  return hull.map(([x, y]) => [centre[0] + x / scale, centre[1] + y / 111.2]);
}

/** A convex line as open rings, cut in two where it crosses the 180th meridian. */
function cut(ring) {
  const side = (keep, edge) =>
    ring.flatMap((b, i) => {
      const a = ring.at(i - 1);
      const crossing = [edge, a[1] + ((b[1] - a[1]) * (edge - a[0])) / (b[0] - a[0])];
      if (keep(a) !== keep(b)) return keep(b) ? [crossing, b] : [crossing];
      return keep(b) ? [b] : [];
    });
  const [edge, turned] = ring.some(([x]) => x > 180) ? [180, -360] : [-180, 360];
  if (ring.every(([x]) => Math.abs(x) <= 180)) return [ring];
  const within = side(([x]) => (turned < 0 ? x <= edge : x >= edge), edge);
  const beyond = side(([x]) => (turned < 0 ? x > edge : x < edge), edge);
  return [within, beyond.map(([x, y]) => [x + turned, y])];
}

function inRing(ring, [lon, lat]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, ay], [bx, by]] = [ring[i], ring[j]];
    if (ay > lat !== by > lat && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const groups = new Map();
for (const [a3, c] of kept) {
  const islands = c.polygons.map(([ring]) => ring);
  if (islands.length < GROUP.islands) continue;
  if (islands.some((ring) => km2(multi([[ring]])) >= GROUP.largestKm2)) continue;
  const scattered = islands.some(([a]) => islands.some(([b]) => apart(a, b) >= GROUP.spanKm));
  if (!scattered) continue;
  const rings = clusters(islands).flatMap((cluster) => cut(around(cluster.flat())));
  for (const [other, { polygons: theirs }] of countries) {
    if (other === a3 || merged.get(other) === a3) continue;
    const over = theirs.some(([land]) =>
      rings.some((r) => land.some((at) => inRing(r, at)) || r.some((at) => inRing(land, at))),
    );
    if (over) fail(`the line around ${c.id} goes over land of ${countries.get(other).id}`);
  }
  // Where two of its own lines cross, what is in both would be judged as outside.
  if (rings.some((r) => rings.some((s) => r !== s && r.some((at) => inRing(s, at))))) {
    fail(`two lines around ${c.id} cross`);
  }
  groups.set(c.id, rings);
}

// Regions: one level for each country.
const admin1 = load('ne_10m_admin_1_states_provinces');
const unused = new Map(
  Object.entries(corrections.levels).map(([a3, level]) => [a3, new Set(Object.keys(level.areas))]),
);
const crimean = new Set(crimea.regions);
const suffixed = new Set();
const renamed = new Set();
const oneCode = new Set();
const regions = [];
for (const { properties: p, geometry } of admin1) {
  let a3 = p.adm0_a3;
  if (a3 === crimea.from && crimean.delete(p.iso_3166_2)) a3 = crimea.to;
  a3 = merged.get(a3) ?? a3;
  // What is no country on the map, such as a military base, has no regions there.
  if (!countries.has(a3)) continue;
  const of = countries.get(a3).id;
  const region = {
    country: of,
    sv: p.name_sv || p.name,
    en: p.name_en || p.name,
    rank: p.labelrank,
    code: p.iso_3166_2,
    own: `${of}-~${p.adm1_code.replace(/[^A-Z0-9]/g, '')}`,
    geometry,
  };
  const level = corrections.levels[a3];
  if (level) {
    const value = p[level.by];
    if (!(value in level.areas)) fail(`${a3}: no level for ${value}`);
    unused.get(a3).delete(value);
    if (level.areas[value] === null) continue;
    Object.assign(region, level.areas[value]);
  }
  const suffix = corrections.svSuffixes[a3];
  if (suffix && region.sv.endsWith(suffix)) {
    region.sv = region.sv.slice(0, -suffix.length);
    suffixed.add(a3);
  }
  if (corrections.svFromEn.includes(a3) && region.sv !== region.en) {
    region.sv = region.en;
    renamed.add(a3);
  }
  // A code that stands for all the parts that have it makes them one area.
  const whole = corrections.oneCode[region.code];
  if (whole) {
    Object.assign(region, { id: region.code }, whole);
    oneCode.add(region.code);
  }
  regions.push(region);
}
for (const a3 of corrections.svFromEn) {
  if (!renamed.has(a3)) fail(`${a3}: the Swedish names are the English ones now`);
}
for (const code of Object.keys(corrections.oneCode)) {
  if (!oneCode.has(code)) fail(`no region has the code ${code}`);
}
if (crimean.size) fail(`no region ${[...crimean]}`);
for (const [a3, values] of unused) {
  if (values.size) fail(`${a3}: nothing is ${[...values]} any more`);
}
for (const a3 of Object.keys(corrections.svSuffixes)) {
  if (!suffixed.has(a3)) fail(`${a3}: no name ends with ${corrections.svSuffixes[a3]} any more`);
}
// The ISO code where it is one of this country's. Where Natural Earth repeats it, the largest has it.
const largest = new Map();
for (const r of regions.filter((r) => !r.id)) {
  if (!new RegExp(`^${r.country}-[A-Z0-9]{1,3}$`).test(r.code)) continue;
  r.area = km2(r.geometry);
  if (!largest.has(r.code) || largest.get(r.code).area < r.area) largest.set(r.code, r);
}
for (const r of regions) r.id ??= largest.get(r.code) === r ? r.code : r.own;
// Dissolving would make one area of two with the same own id.
const own = regions.filter((r) => r.id === r.own).map((r) => r.own);
if (new Set(own).size !== own.length) fail('two regions got the same id');
correct(corrections.regions, regions);

// A country of one region has no file.
const byCountry = Map.groupBy(regions, (r) => r.country);
for (const [of, list] of byCountry) {
  if (new Set(list.map((r) => r.id)).size < 2) byCountry.delete(of);
}
const regionFeatures = [...byCountry.values()]
  .flat()
  .map(({ id, country, sv, en, rank, geometry }) =>
    feature({ id, country, sv, en, rank }, geometry),
  );

// Places: [sv, en, country, lon, lat, thousands of people, capital, id]
const places = load('ne_10m_populated_places').map(({ properties: p }) => {
  let a3 = corrections.placeCountries[p.ADM0_A3] ?? p.ADM0_A3;
  if (a3 === crimea.from && inCrimea([p.LONGITUDE, p.LATITUDE])) a3 = crimea.to;
  return {
    sv: p.NAME_SV || p.NAME,
    en: p.NAME_EN || p.NAME,
    country: country(merged.get(a3) ?? a3).id,
    at: [round(p.LONGITUDE, 3), round(p.LATITUDE, 3)],
    people: Math.max(0, Math.round(p.POP_MAX / 1000)),
    capital: p.FEATURECLA === 'Admin-0 capital' ? 1 : 0,
    id: `p${p.NE_ID}`,
  };
});
// What Natural Earth does not have at all.
for (const added of corrections.addPlaces) {
  if (places.some((p) => p.country === added.country && p.en === added.en)) {
    fail(`${added.en} is in Natural Earth now`);
  }
  places.push(added);
}
correct(corrections.places, places);
if (new Set(places.map((p) => p.id)).size !== places.length) fail('two places got the same id');
for (const [of, name] of Object.entries(corrections.capitals)) {
  const own = places.filter((p) => p.country === of);
  const capital = own.find((p) => p.en === name) ?? fail(`${of} has no place ${name}`);
  for (const place of own) place.capital = place === capital ? 1 : 0;
}
for (const state of states) {
  const capitals = places.filter((p) => p.country === state && p.capital);
  if (capitals.length !== 1) fail(`${state} has ${capitals.length} capitals: ${capitals.map((p) => p.en)}`);
}
places.sort((a, b) => b.capital - a.capital || b.people - a.people || a.en.localeCompare(b.en, 'en'));

const write = (name, features) =>
  writeFileSync(`${work}/${name}.json`, JSON.stringify({ type: 'FeatureCollection', features }));
write('countries', countryFeatures);
write('regions', regionFeatures);
// Rivers and lakes, without names.
for (const [name, source] of [
  ['rivers', 'ne_50m_rivers_lake_centerlines'],
  ['lakes', 'ne_50m_lakes'],
]) {
  write(name, load(source).filter((f) => f.geometry).map((f) => feature({}, f.geometry)));
}

const run = (...args) => execFileSync(mapshaper, ['-quiet', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const topojson = ['format=topojson', 'id-field=id'];
// The small ones keep every point; of the others, what is finer than 1 km goes. Their grid is fine,
// for a country of one km.
run('-i', `${work}/countries.json`, '-dissolve', 'id', 'copy-fields=sv,en,at,rank',
  '-simplify', 'variable', 'interval=this.area < 1.5e9 ? 0 : 1000', 'keep-shapes',
  '-each', 'inner=[+this.innerX.toFixed(4), +this.innerY.toFixed(4)]',
  '-o', ...topojson, 'quantization=100000', `${work}/countries.topo`);
// Simplified all at once, so that neighbours keep one border.
run('-i', `${work}/regions.json`, '-dissolve', 'id', 'copy-fields=country,sv,en,rank',
  '-simplify', '25%', 'keep-shapes',
  '-each', 'at=[+this.innerX.toFixed(4), +this.innerY.toFixed(4)]',
  '-split', 'country', '-o', ...topojson, 'quantization=40000', 'singles', `${work}/regions/`);
run('-i', `${work}/rivers.json`, `${work}/lakes.json`, 'combine-files',
  '-o', 'format=topojson', 'quantization=40000', `${work}/water.topo`);

/** Whether a position is inside the rings that the arcs of a geometry make. */
function holds({ type, arcs }, { arcs: stored, transform: { scale, translate } }, [lon, lat]) {
  let inside = false;
  for (const ring of (type === 'Polygon' ? [arcs] : arcs).flat()) {
    const points = ring.flatMap((index) => {
      let x = 0;
      let y = 0;
      const arc = stored[index < 0 ? ~index : index].map(([dx, dy]) => {
        x += dx;
        y += dy;
        return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
      });
      return index < 0 ? arc.reverse() : arc;
    });
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [[ax, ay], [bx, by]] = [points[i], points[j]];
      if (ay > lat !== by > lat && lon < ((bx - ax) * (lat - ay)) / (by - ay) + ax) inside = !inside;
    }
  }
  return inside;
}

/** A ring as a new arc of the topology, stored as its arcs are. */
function arc({ arcs, transform: { scale, translate } }, ring) {
  let [x, y] = [0, 0];
  const stored = [...ring, ring[0]].map((position) => {
    const [nx, ny] = position.map((v, i) => Math.round((v - translate[i]) / scale[i]));
    const step = [nx - x, ny - y];
    [x, y] = [nx, ny];
    return step;
  });
  return arcs.push(stored.filter(([dx, dy], i) => i === 0 || dx || dy)) - 1;
}

/**
 * The areas of a file of mapshaper's, in the order of their ids and with these values only. An area
 * with a line around it is the line; its islands are then in `islets`, only to be drawn.
 */
function areas(file, lines = new Map()) {
  const topology = JSON.parse(readFileSync(file));
  const [{ geometries }] = Object.values(topology.objects);
  const list = geometries.map(({ type, arcs, id, properties: { sv, en, at, inner, rank } }) => {
    if (!type) fail(`${id} lost its shape`);
    // A name is drawn inside what it names: where Natural Earth's spot is not, another.
    const spot = inner && !holds({ type, arcs }, topology, at) ? inner : at;
    return { type, id, properties: { sv, en, at: spot, rank }, arcs };
  });
  list.sort((a, b) => (a.id < b.id ? -1 : 1));
  const islets = [];
  for (const area of list.filter(({ id }) => lines.has(id))) {
    islets.push({ type: area.type, id: area.id, arcs: area.arcs });
    area.type = 'MultiPolygon';
    area.arcs = lines.get(area.id).map((ring) => [[arc(topology, ring)]]);
    area.properties.group = true;
  }
  return {
    type: 'Topology',
    transform: topology.transform,
    objects: {
      areas: { type: 'GeometryCollection', geometries: list },
      ...(islets.length && { islets: { type: 'GeometryCollection', geometries: islets } }),
    },
    arcs: topology.arcs,
  };
}

const files = new Map([['countries.json', areas(`${work}/countries.topo`, groups)]]);
for (const of of [...byCountry.keys()].sort()) {
  files.set(`regions/${of}.json`, areas(`${work}/regions/${of}.json`));
}
files.set(
  'regions.json',
  [...files]
    .filter(([name]) => name.startsWith('regions/'))
    .flatMap(([, file]) => file.objects.areas.geometries)
    .map((g) => [g.id, g.properties.sv, g.properties.en])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
);
files.set(
  'places.json',
  places.map((p) => [p.sv, p.en, p.country, ...p.at, p.people, p.capital, p.id]),
);
files.set('facts.json', facts);
files.set('water.json', JSON.parse(readFileSync(`${work}/water.topo`)));

// Questions that were made name areas by id: none may vanish.
const idsIn = (countriesFile, regionsFile) => [
  ...countriesFile.objects.areas.geometries.map((g) => g.id),
  ...regionsFile.map(([id]) => id),
];
if (existsSync(`${out}/countries.json`)) {
  const before = idsIn(
    JSON.parse(readFileSync(`${out}/countries.json`)),
    JSON.parse(readFileSync(`${out}/regions.json`)),
  );
  const now = new Set(idsIn(files.get('countries.json'), files.get('regions.json')));
  const gone = before.filter((id) => !now.has(id));
  if (gone.length) fail(`ids would vanish (see README.md): ${gone}`);
}
rmSync(`${out}/regions`, { recursive: true, force: true });
mkdirSync(`${out}/regions`);
for (const [name, content] of files) {
  writeFileSync(`${out}/${name}`, `${JSON.stringify(content)}\n`);
}
console.log(`map: a line around ${[...groups].map(([id, r]) => `${id} (${r.length})`).join(', ')}`);
console.log(
  `map: ${files.get('countries.json').objects.areas.geometries.length} countries, ` +
    `${byCountry.size} with regions (${files.get('regions.json').length}), ${places.length} places`,
);
