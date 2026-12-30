import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { OutgoingHttpHeaders } from 'node:http';
import { expect } from '@playwright/test';
import { createGame, join, subscribe, type TestGame } from '../live-game';
import { send } from './send';
import { test } from '../host';

// proxy-test.sh runs these twice: with TRUSTED_PROXY naming the HTTPS proxy and no PUBLIC_URL, and
// with no trusted proxy and a PUBLIC_URL.
const trusted = process.env.PROXY_TEST_TRUSTED === 'true';
const publicUrl = 'https://quiz.example.test';

// Two names of the frontend container, on two networks: the tests have another address on each.
const plain = 'http://first-door:8080';
const proxied = 'https://first-door:8443';
const otherPlain = 'http://second-door:8080';
const otherProxied = 'https://second-door:8443';

/** The status of a WebSocket handshake: 101 if it opens, 403 if the origin is refused. */
async function handshake(server: string, origin: string, headers: OutgoingHttpHeaders = {}) {
  const response = await send(`${server}/api/live`, 'GET', {
    Connection: 'Upgrade',
    Upgrade: 'websocket',
    'Sec-WebSocket-Version': '13',
    'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
    Origin: origin,
    ...headers,
  });
  return response.status;
}

/** Joins with a PIN that no game has, claiming to be another client each time. */
async function guess(server: string): Promise<string> {
  const forged = `198.51.100.${Math.floor(Math.random() * 254) + 1}`;
  const response = await send(
    `${server}/api/games/nogame/players`,
    'POST',
    { 'Content-Type': 'application/json', 'X-Forwarded-For': forged, 'X-Real-IP': forged },
    JSON.stringify({ joinId: randomUUID(), nickname: 'Bo' }),
  );
  return JSON.parse(response.body).code;
}

async function useUpGuesses(server: string, count: number) {
  const codes = await Promise.all(Array.from({ length: count }, () => guess(server)));
  expect(codes.filter((code) => code !== 'game_not_found')).toEqual([]);
}

test('a page of the same origin connects, and one of another origin does not', async () => {
  expect(await handshake(plain, plain)).toBe(101);
  expect(await handshake(plain, 'http://evil.example')).toBe(403);
  expect(await handshake(proxied, 'https://evil.example')).toBe(403);
  // Through the proxy, the backend knows that the page is https only if it trusts the proxy.
  expect(await handshake(proxied, proxied)).toBe(trusted ? 101 : 403);
  // Also with the port left out of the address.
  expect(await handshake(proxied, 'https://quiz.lan', { Host: 'quiz.lan' })).toBe(
    trusted ? 101 : 403,
  );
});

test('the description of the API is not served with an https PUBLIC_URL', async () => {
  const described = await send(`${plain}/api/openapi`, 'GET', {});
  // With TRUSTED_PROXY there is no PUBLIC_URL, and so it is served.
  expect(described.status).toBe(trusted ? 200 : 404);
  if (trusted) {
    return;
  }
  // Also written so that nginx and the backend could read it differently.
  for (const path of [
    '/api/openapi',
    '/api/openapi/',
    '/api/openapi.yaml',
    '/api/%6Fpenapi',
    '//api//openapi',
    '/api/openapi;x',
    '/api/;x/openapi',
    '/api/x/..;/openapi',
    '/api;x/openapi',
  ]) {
    for (const server of [plain, proxied]) {
      const response = await send(`${server}${path}`, 'GET', {});
      expect(response.body, `${server}${path}`).not.toContain('"openapi"');
      expect(response.body, `${server}${path}`).not.toContain('openapi: ');
    }
  }
});

test('pages of PUBLIC_URL connect', async () => {
  expect(await handshake(plain, publicUrl)).toBe(trusted ? 403 : 101);
  expect(await handshake(proxied, publicUrl)).toBe(trusted ? 403 : 101);
});

test('a client cannot fake the scheme, host or port', async () => {
  const secure = plain.replace('http:', 'https:');
  expect(await handshake(plain, secure, { 'X-Forwarded-Proto': 'https' })).toBe(403);
  expect(await handshake(plain, secure, { Forwarded: 'proto=https' })).toBe(403);
  expect(
    await handshake(plain, 'http://evil.example:8080', { 'X-Forwarded-Host': 'evil.example' }),
  ).toBe(403);
  expect(
    await handshake(plain, 'http://first-door:1234', { 'X-Forwarded-Port': '1234' }),
  ).toBe(403);
  // The trusted proxy says what the scheme is, whatever the client claims. An untrusted one is not
  // believed, so the page then has to look like the plain http that reaches the frontend.
  expect(
    await handshake(proxied, proxied.replace('https:', 'http:'), { 'X-Forwarded-Proto': 'http' }),
  ).toBe(trusted ? 403 : 101);
});

test.describe('in a browser', () => {
  let game: TestGame;

  test.beforeEach(async ({ request }) => {
    game = await createGame(request);
  });

  test.afterEach(async () => {
    await game.remove();
  });

  test('the app behind the HTTPS proxy connects with wss', async ({ page }) => {
    test.skip(!trusted, 'the handshakes above show that it is refused');
    await page.goto(`${proxied}/`);

    const { url, state } = await subscribe(page, game.host);

    expect(url).toBe('wss://first-door:8443/api/live');
    expect(state.role).toBe('host');
  });

  // nginx here gives up on a quiet connection after 4 s, see short-proxy-timeout.sh.
  test('a quiet connection outlasts the general timeout of nginx', async ({ context, request }) => {
    test.skip(!trusted, 'once is enough: nginx treats it the same either way');
    const live = await context.newPage();
    const control = await context.newPage();
    for (const page of [live, control]) {
      await page.goto(`${plain}/`);
    }
    await subscribe(live, game.host);
    await subscribe(control, game.host, '/test/live-without-timeout');

    await live.waitForTimeout(8_000);
    await join(request, game.pin, 'Bo');

    await live.waitForFunction(() => {
      const { states, socket } = window as unknown as { states: unknown[]; socket: WebSocket };
      return states.length > 1 && socket.readyState === WebSocket.OPEN;
    });
    expect(
      await control.evaluate(() => (window as unknown as { socket: WebSocket }).socket.readyState),
      'the same connection without the timeout of /api/live',
    ).toBe(3);
  });
});

test('the timeout of /api/live is longer than a question can last', async ({ request }) => {
  const limits = await request.post(`/api/quizzes/${randomUUID()}/questions?version=1`, {
    data: { id: randomUUID(), timeLimitSeconds: 1_000_000 },
  });
  const { errors } = await limits.json();
  const longest = errors.find(
    (error: { pointer: string }) => error.pointer === '/timeLimitSeconds',
  ).params.max;

  const config = await readFile('/nginx/default.conf.template', 'utf8');
  const location = /location = \/api\/live \{[^}]*?\n\s*proxy_read_timeout (\d+)([smh]?);/.exec(
    config,
  );
  expect(location, 'proxy_read_timeout in the location of /api/live').not.toBeNull();
  const [, value, unit] = location!;
  const seconds = Number(value) * ({ m: 60, h: 3600 }[unit] ?? 1);
  // A question closes 1 s after its time limit.
  expect(seconds).toBeGreaterThan(longest + 1);
});

// Last: it blocks the addresses of the tests for a minute, so that they could not join a game.
test('wrong PINs are counted by the real address of the client', async () => {
  // Through the trusted proxy the client is the test; without trust it is the proxy itself.
  const first = trusted ? proxied : plain;
  await useUpGuesses(first, 100);
  expect(await guess(first)).toBe('too_many_attempts');

  if (trusted) {
    // The same client without the proxy, so it was not counted as the proxy.
    expect(await guess(plain)).toBe('too_many_attempts');
    // Another client behind the same proxy is not affected.
    expect(await guess(otherProxied)).toBe('game_not_found');
    // Nor can a client that goes past the proxy pose as someone else. It has one guess counted.
    await useUpGuesses(otherPlain, 99);
    expect(await guess(otherPlain)).toBe('too_many_attempts');
  } else {
    // Another client, and the proxy, which is one more.
    expect(await guess(otherPlain)).toBe('game_not_found');
    expect(await guess(proxied)).toBe('game_not_found');
    await useUpGuesses(proxied, 99);
    // All who come through an untrusted proxy count as one.
    expect(await guess(otherProxied)).toBe('too_many_attempts');
  }
});
