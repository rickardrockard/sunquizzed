// The flags that scripts/flags/build.sh made: the pictures, their list and the countries agree.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const resources = new URL('../../backend/src/main/resources/', import.meta.url);
const media = new URL('../public/media/', import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, resources)));
const flags = json('flags.json');

test('each country that is a state has one flag, under a random name of its own', () => {
  const states = Object.entries(json('map/facts.json')).filter(([, facts]) => facts.state);
  assert.deepEqual(flags.map((flag) => flag.country).sort(), states.map(([id]) => id).sort());
  const files = flags.map((flag) => flag.file);
  for (const file of files) {
    assert.match(
      file,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/,
    );
  }
  assert.equal(new Set(files).size, files.length);
  assert.deepEqual(files, [...files].sort(), 'by file, which tells nothing of the country');
  assert.deepEqual(readdirSync(media).sort(), files);
});

test('each picture is lossless, without metadata, and of the size in the list', () => {
  for (const { country, file, width, height } of flags) {
    const bytes = readFileSync(new URL(file, media));
    // One chunk, that of lossless WebP: no place for EXIF, XMP or a colour profile.
    assert.equal(bytes.toString('latin1', 0, 4), 'RIFF', country);
    assert.equal(bytes.toString('latin1', 8, 16), 'WEBPVP8L', country);
    const chunk = bytes.readUInt32LE(16);
    assert.equal(bytes.length, 20 + chunk + (chunk % 2), country);
    const header = bytes.readUInt32LE(21);
    assert.deepEqual(
      [(header & 0x3fff) + 1, ((header >>> 14) & 0x3fff) + 1],
      [width, height],
      country,
    );
    assert.equal(Math.max(width, height), 1600, country);
    // Only Nepal's is no rectangle.
    assert.equal(Boolean((header >>> 28) & 1), country === 'NP', `${country}: transparency`);
  }
});
