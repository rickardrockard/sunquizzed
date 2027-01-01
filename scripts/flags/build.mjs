// build.mjs <commons.txt> <resources> <media>: see build.sh. README.md says what it makes.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import sharp from 'sharp';

// country-flags, by commit, and git's name of its folder "svg" there, which holds every file of it.
const COMMIT = 'c09927e63705529bbf59ca6684cd9b23225dddad';
const SVG_TREE = '64347a1142b18969b517eccff6e4464a03b1a1f8';
const LONGER_SIDE = 1600;

const [commonsList, resources, media] = process.argv.slice(2);
const fail = (message) => {
  console.error(`flags: ${message}`);
  process.exit(1);
};
const sha1 = (...parts) => {
  const hash = createHash('sha1');
  for (const part of parts) hash.update(part);
  return hash.digest();
};

// Every download into an empty directory of its own. Nothing in them is run.
async function download(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'flag-build-script/1.0' } });
  if (!response.ok) fail(`${response.status} from ${url}`);
  const file = `${mkdtempSync('/tmp/download-')}/file`;
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

const svgs = mkdtempSync('/tmp/svg-');
const archive = await download(
  `https://codeload.github.com/hampusborgos/country-flags/tar.gz/${COMMIT}`,
);
execFileSync('tar', ['-xzf', archive, '-C', svgs, '--strip-components=2', '--wildcards', '*/svg/*']);
const tree = Buffer.concat(
  readdirSync(svgs)
    .sort()
    .flatMap((name) => {
      const content = readFileSync(`${svgs}/${name}`);
      return [Buffer.from(`100644 ${name}\0`), sha1(`blob ${content.length}\0`, content)];
    }),
);
if (sha1(`tree ${tree.length}\0`, tree).toString('hex') !== SVG_TREE) {
  fail(`the files of country-flags at ${COMMIT} are not the pinned ones`);
}

const commons = new Map();
for (const line of readFileSync(commonsList, 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [country, sum, url] = line.split(' ');
  const file = await download(url);
  if (sha1(readFileSync(file)).toString('hex') !== sum) {
    fail(`${country}: not the pinned file, see README.md: ${url}`);
  }
  commons.set(country, file);
}

const facts = JSON.parse(readFileSync(`${resources}/map/facts.json`, 'utf8'));
const countries = Object.keys(facts).filter((id) => facts[id].state);

// A name is made once and then kept: games, copies and history hold it.
const listFile = `${resources}/flags.json`;
const old = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : [];
const names = new Map(old.map(({ country, file }) => [country, file]));
for (const [country, file] of names) {
  if (!countries.includes(country)) fail(`${file} would vanish: ${country} is no state any more`);
}
const listed = new Set(names.values());
for (const file of readdirSync(media)) {
  if (!listed.has(file)) fail(`${file} is not in flags.json, which keeps the names`);
}
for (const country of commons.keys()) {
  if (!countries.includes(country)) fail(`${country} of commons.txt is no state`);
}

/** The picture: 1600 pixels on the longer side, in the proportions that the source is shown in. */
async function render(country, file) {
  const source = readFileSync(file, 'utf8');
  const root = source.match(/<svg\b[^>]*>/)?.[0] ?? fail(`${country}: no <svg>`);
  const attribute = (name) => root.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
  const box = attribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const size = [attribute('width'), attribute('height')].map((value) => value && Number(value));
  const [width, height] = size[0] && size[1] ? size : (box?.slice(2) ?? []);
  if (!(width > 0 && height > 0)) fail(`${country}: no size in ${root}`);
  // Stretching the viewBox to the size, below, is right only if the two have the same proportions.
  if (box && Math.abs((box[2] / box[3]) * (height / width) - 1) > 0.001) {
    fail(`${country}: width and height are not in the proportions of the viewBox`);
  }
  const scale = LONGER_SIDE / Math.max(width, height);
  const pixels = { width: Math.round(width * scale), height: Math.round(height * scale) };
  // Filled to the edges: what rounding to whole pixels changes is less than one.
  const sized =
    `${root.replace(/\s(width|height|viewBox|preserveAspectRatio)="[^"]*"/g, '').slice(0, -1)}` +
    ` width="${pixels.width}" height="${pixels.height}"` +
    ` viewBox="${(box ?? [0, 0, width, height]).join(' ')}" preserveAspectRatio="none">`;
  const picture = sharp(Buffer.from(source.replace(root, () => sized)));
  // Where two colours meet, librsvg leaves pixels partly transparent, and the page would shine
  // through. Only a flag that is not a rectangle, Nepal's, has wholly transparent ones and needs that.
  const alpha = (await picture.stats()).channels[3];
  if (alpha.min > 0) picture.removeAlpha();
  const { data, info } = await picture
    .webp({ lossless: true, quality: 100, effort: 6 })
    .toBuffer({ resolveWithObject: true });
  if (info.width !== pixels.width || info.height !== pixels.height) {
    fail(`${country}: ${info.width}x${info.height}, not ${pixels.width}x${pixels.height}`);
  }
  return { data, ...pixels };
}

// All are made before any is written.
const flags = [];
for (const country of countries) {
  const file = commons.get(country) ?? `${svgs}/${country.toLowerCase()}.svg`;
  if (!existsSync(file)) fail(`${country} has no flag`);
  const { data, width, height } = await render(country, file);
  flags.push({ country, file: names.get(country) ?? `${randomUUID()}.webp`, width, height, data });
}
flags.sort((a, b) => (a.file < b.file ? -1 : 1));

function write(file, content) {
  if (existsSync(file) && readFileSync(file).equals(Buffer.from(content))) return 0;
  writeFileSync(file, content);
  return 1;
}
// The list first: it keeps the names also if the run is stopped here.
const rows = flags.map(({ data, ...flag }) => JSON.stringify(flag));
let changed = write(listFile, `[\n${rows.join(',\n')}\n]\n`);
for (const { file, data } of flags) changed += write(`${media}/${file}`, data);
const bytes = flags.reduce((sum, { data }) => sum + data.length, 0);
const largest = Math.max(...flags.map(({ data }) => data.length));
console.log(
  `flags: ${flags.length} flags, ${bytes} bytes, at most ${largest}; ${changed} files changed`,
);
