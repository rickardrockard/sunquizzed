// Files to upload, and uploading them as a page of the app does.
import { crc32, deflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';

/** A real H.264 video with AAC, from the backend's tests: see compose.yaml. */
export const video = () => readFileSync('/media-samples/video.mp4');

/** Silent MP3 frames of 128 kbit/s at 44.1 kHz: about 38 to the second. */
export function sound(frames: number) {
  const bytes = Buffer.alloc(frames * 417);
  for (let at = 0; at < bytes.length; at += 417) bytes.set([0xff, 0xfb, 0x90, 0x00], at);
  return bytes;
}

function chunk(type: string, data: Buffer) {
  const sized = Buffer.alloc(data.length + 12);
  sized.writeUInt32BE(data.length, 0);
  sized.write(type, 4, 'latin1');
  data.copy(sized, 8);
  sized.writeUInt32BE(crc32(sized.subarray(4, data.length + 8)), data.length + 8);
  return sized;
}

/** A PNG of noise, or, with 16 bits a channel and alpha, a plain one that decodes to 8 bytes a pixel. */
export function png(width: number, height: number, deep = false) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set(deep ? [16, 6] : [8, 2], 8);
  const row = 1 + width * (deep ? 8 : 3);
  const pixels = Buffer.alloc(row * height);
  if (!deep) {
    let seed = 1;
    for (let at = 0; at < pixels.length; at++) {
      seed = (seed * 48271) % 2147483647;
      pixels[at] = at % row === 0 ? 0 : seed & 0xff;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** `request` is that of a logged-in browser. */
export async function upload(request: APIRequestContext, base: string, data: Buffer) {
  // The first request of a browser brings the cookie.
  await request.get(`${base}/api/account`);
  const { cookies } = await request.storageState();
  const token = cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value;
  return request.post(`${base}/api/media`, {
    data,
    headers: { 'X-XSRF-TOKEN': token, 'Content-Type': 'application/octet-stream' },
  });
}

export async function remove(request: APIRequestContext, base: string, file: string) {
  const { cookies } = await request.storageState();
  const token = cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value;
  return request.delete(`${base}/api/media/${file}`, { headers: { 'X-XSRF-TOKEN': token } });
}
