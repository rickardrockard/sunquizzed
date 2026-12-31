// A stand-in for MeTube 2026.12.25, as far as the app uses it: no network, nothing from YouTube.
// The start of the video's id chooses what happens: "long" is 1000 seconds, "slow" takes a
// minute to download, "gone" is refused; any other is 30 seconds and takes 4.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

/** By address, as MeTube has one entry for each. */
const entries = new Map();
const files = new Map();

/** Silent MP3 frames of 128 kbit/s at 44.1 kHz; what is stored goes by the content. */
function sound(seconds) {
  const bytes = Buffer.alloc(Math.ceil(seconds * 38.3) * 417);
  for (let at = 0; at < bytes.length; at += 417) bytes.set([0xff, 0xfb, 0x90, 0x00], at);
  return bytes;
}

function add(body) {
  const id = new URL(body.url).searchParams.get('v') ?? '';
  const known = entries.get(body.url);
  if (known && known.where !== 'done') {
    return { status: 'ok', msg: `Already in queue: ${known.title}` };
  }
  const prefix = body.custom_name_prefix;
  const entry = {
    url: body.url,
    custom_name_prefix: prefix,
    title: `${prefix}Stand-in ${id}`,
    quality: body.quality,
    download_type: body.download_type,
    duration:
      body.clip_start == null
        ? id.startsWith('long')
          ? 1000
          : 30
        : body.clip_end - body.clip_start,
    live_status: null,
    where: 'pending',
    status: 'pending',
    takes: id.startsWith('slow') ? 60_000 : 4_000,
  };
  if (id.startsWith('gone')) {
    Object.assign(entry, { where: 'done', status: 'error', msg: 'ERROR: Private video' });
  }
  entries.set(body.url, entry);
  return entry.status === 'error' ? { status: 'error', msg: entry.msg } : { status: 'ok' };
}

/** The queue moves by the clock. */
function move() {
  for (const entry of entries.values()) {
    if (entry.where !== 'queue') continue;
    const part = (Date.now() - entry.started) / entry.takes;
    if (part < 1) {
      Object.assign(entry, { status: 'downloading', percent: part * 100 });
      continue;
    }
    const video = entry.download_type === 'video';
    const filename = `${entry.title}.${video ? 'mp4' : 'm4a'}`;
    files.set(filename, video ? readFileSync('/samples/video.mp4') : sound(entry.duration));
    Object.assign(entry, { where: 'done', status: 'finished', percent: 100, filename });
  }
}

function post(path, body) {
  if (path === 'add') return add(body);
  for (const url of body.ids) {
    const entry = entries.get(url);
    if (path === 'start' && entry?.where === 'pending') {
      Object.assign(entry, { where: 'queue', status: 'preparing', started: Date.now() });
    } else if (path === 'delete' && entry && (entry.where === 'done') === (body.where === 'done')) {
      entries.delete(url);
      if (body.delete_files) files.delete(entry.filename);
    }
  }
  return { status: 'ok' };
}

createServer(async (request, response) => {
  const answer = (status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  try {
    move();
    const path = decodeURIComponent(new URL(request.url, 'http://metube').pathname.slice(1));
    const [folder, name] = path.split('/');
    if (request.method === 'POST') {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      answer(200, post(path, JSON.parse(Buffer.concat(chunks))));
    } else if (path === 'version') {
      answer(200, { 'yt-dlp': 'none', version: '2026.12.25' });
    } else if (path === 'history') {
      const list = (where) => [...entries.values()].filter((entry) => entry.where === where);
      answer(200, { done: list('done'), queue: list('queue'), pending: list('pending') });
    } else if ((folder === 'download' || folder === 'audio_download') && files.has(name)) {
      response.writeHead(200, { 'Content-Length': files.get(name).length });
      response.end(request.method === 'HEAD' ? undefined : files.get(name));
    } else {
      answer(404, {});
    }
  } catch (error) {
    console.error(error);
    answer(500, {});
  }
}).listen(8081, () => console.log('MeTube stand-in on 8081'));
