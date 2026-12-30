import { randomBytes, randomUUID } from 'node:crypto';
import { request as http, type ClientRequest, type IncomingMessage } from 'node:http';
import { request as https } from 'node:https';
import type { Duplex } from 'node:stream';
import { expect, test } from '@playwright/test';
import { send } from './send';

// Limits by address (ADR 0020). proxy-test.sh runs them with and without
// TRUSTED_PROXY, and the tests have another address on each of the frontend's two networks.
const trusted = process.env.PROXY_TEST_TRUSTED === 'true';

interface Opened {
  status: number;
  body: string;
  close: () => void;
}

/** A WebSocket that stays open and says nothing, if the server lets it open. */
function live(server: string): Promise<Opened> {
  const url = `${server}/api/live`;
  const start = url.startsWith('https:') ? https : http;
  const request = start(url, {
    rejectUnauthorized: false,
    agent: false,
    headers: {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
    },
  });
  request.end();
  return answer(request);
}

/** An upload that sends its headers and then no more, so that it stays under way. */
function upload(
  server: string,
  method = 'POST',
  headers: Record<string, string> = {},
): { request: ClientRequest; answered: Promise<Opened> } {
  const request = http(`${server}/api/media`, {
    method,
    agent: false,
    headers: { ...headers, 'Content-Length': 1000 },
  });
  const answered = answer(request);
  request.flushHeaders();
  return { request, answered };
}

function answer(request: ClientRequest): Promise<Opened> {
  return new Promise((resolve, reject) => {
    request.on('upgrade', (response, socket: Duplex) => {
      socket.on('error', () => {});
      resolve({ status: response.statusCode!, body: '', close: () => socket.destroy() });
    });
    request.on('response', (response: IncomingMessage) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode!, body, close: () => request.destroy() }),
      );
    });
    request.on('error', reject);
  });
}

test('one address has 500 live connections, behind the proxy the address of the client', async () => {
  const proxied = 'https://first-door:8443';
  const open: Opened[] = [];
  try {
    for (let i = 0; i < 10; i++) {
      open.push(...(await Promise.all(Array.from({ length: 50 }, () => live(proxied)))));
    }
    expect(open.filter((connection) => connection.status !== 101)).toEqual([]);

    const more = await live(proxied);
    open.push(more);
    expect(more.status).toBe(429);
    // Another client of the same proxy: the same address if the proxy is not trusted.
    const other = await live('https://second-door:8443');
    open.push(other);
    expect(other.status).toBe(trusted ? 101 : 429);
  } finally {
    open.forEach((connection) => connection.close());
  }
  // Closed ones make room.
  await expect(async () => {
    const again = await live(proxied);
    again.close();
    expect(again.status).toBe(101);
  }).toPass({ timeout: 5_000 });
});

test('one address has 20 uploads under way', async () => {
  // Past the HTTPS proxy, which would take in each upload itself before passing it on.
  const server = 'http://first-door:8080';
  // One more than may be: whichever nginx hears last is refused.
  // nginx stores the body of any method, so each of them counts.
  const open = Array.from({ length: 21 }, (_, i) => upload(server, i % 2 ? 'PUT' : 'POST'));
  try {
    for (const { answered } of open) {
      answered.catch(() => {});
    }
    // The others never answer: the rest of their bodies never comes.
    const refused = await Promise.race(open.map(({ answered }) => answered));
    expect(refused.status).toBe(429);
    expect(JSON.parse(refused.body).code).toBe('too_many_uploads');

    // Listing the files is no upload, and another address has its own.
    for (const url of [`${server}/api/media`, 'http://second-door:8080/api/media']) {
      const listed = await fetch(url);
      expect(listed.status).toBe(401);
    }
  } finally {
    open.forEach(({ request }) => request.destroy());
  }
});

test('an IPv6 network of /64 counts as one address', async () => {
  test.skip(!trusted, 'only through a trusted proxy can a test have any address');
  const server = 'http://first-door:8444';
  const from = (address: string) => ({ 'X-Test-Client': address });

  // nginx's limit.
  const open = Array.from({ length: 21 }, (_, i) =>
    upload(server, 'POST', from(`2001:db8:1:2::${(i + 1).toString(16)}`)),
  );
  try {
    for (const { answered } of open) {
      answered.catch(() => {});
    }
    expect((await Promise.race(open.map(({ answered }) => answered))).status).toBe(429);
    const other = await send(`${server}/api/media`, 'POST', from('2001:db8:1:3::1'), 'x');
    expect(other.status).not.toBe(429);
  } finally {
    open.forEach(({ request }) => request.destroy());
  }

  // The backend's limit: 100 wrong PINs a minute.
  const guess = async (address: string) => {
    const response = await send(
      `${server}/api/games/000000/players`,
      'POST',
      { ...from(address), 'Content-Type': 'application/json' },
      JSON.stringify({ joinId: randomUUID(), nickname: 'Eve' }),
    );
    return JSON.parse(response.body).code;
  };
  await Promise.all(Array.from({ length: 100 }, (_, i) => guess(`2001:db8:2:2:${i + 1}::1`)));
  expect(await guess('2001:db8:2:2:ffff:ffff:ffff:ffff')).toBe('too_many_attempts');
  expect(await guess('2001:db8:2:3::1')).toBe('game_not_found');
});
