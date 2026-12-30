import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { send } from './send';

// See behind-proxy.spec.ts for the two rounds. PUBLIC_URL is set in the untrusted one only.
const trusted = process.env.PROXY_TEST_TRUSTED === 'true';
const plain = 'http://first-door:8080';
const proxied = 'https://first-door:8443';

const status = async (host: string, path = '/') =>
  (await send(`${plain}${path}`, 'GET', { Host: host })).status;

test('addresses and local names are accepted', async () => {
  for (const host of [
    '10.0.0.80',
    '192.168.1.5:8090',
    '[::1]:8090',
    '[fe80::1]',
    'localhost:8090',
    'quizbox',
    'quiz.local',
    'Quiz.LAN:1234',
    'quiz.lan.',
    'quiz.internal',
    'quiz.home.arpa',
  ]) {
    expect(await status(host), host).toBe(200);
  }
});

test('a name that a page on the internet could have is refused, on every path', async () => {
  for (const host of [
    'evil.example',
    'evil.com.',
    '10.0.0.80.nip.io',
    'quiz.local.evil.example',
    'local.evil.example:8090',
    'quiz.example.test.evil.example',
  ]) {
    for (const path of [
      '/',
      '/api/info',
      '/api/live',
      '/api/login/keycloak',
      '/auth/realms/sunquizzed/protocol/openid-connect/auth',
    ]) {
      expect(await status(host, path), `${host} ${path}`).toBe(421);
    }
  }
});

test('the host of PUBLIC_URL is accepted only when it is set', async () => {
  for (const host of ['quiz.example.test', 'QUIZ.example.test:8443']) {
    expect(await status(host), host).toBe(trusted ? 421 : 200);
  }
});

// With an absolute address in the request line, nginx takes the host from there and not from Host.
test('the backend is told the host name that was checked', async () => {
  const handshake = async (origin: string) =>
    (
      await send(
        plain,
        'GET',
        {
          Host: 'evil.example:8080',
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
          Origin: origin,
        },
        undefined,
        `${plain}/api/live`,
      )
    ).status;

  expect(await handshake('http://evil.example:8080')).toBe(403);
  expect(await handshake(plain)).toBe(101);
});

/** Keycloak's login page, as the app sends a browser there through `server`. */
const loginPage = async (server: string, headers: Record<string, string>) => {
  const { location } = await send(`${server}/api/login/keycloak`, 'GET', headers);
  // A path, so that the browser stays on the address that it is on.
  expect(location).toMatch(/^\/auth\/realms\/sunquizzed\/protocol\/openid-connect\/auth\?/);
  return send(`${server}${location}`, 'GET', headers);
};

// Keycloak would put it before every address on its pages.
test('a client cannot give the app a path prefix', async () => {
  const page = await loginPage(plain, {
    Host: new URL(plain).host,
    'X-Forwarded-Prefix': '/evil',
  });

  expect(page.status).toBe(200);
  expect(page.body).not.toContain('/evil');
});

test("Keycloak's pages name the address that the browser used", async () => {
  // Where the login form is sent to, on the login page that `server` gives a browser at `base`.
  const action = async (server: string, base: string) => {
    const page = await loginPage(server, { Host: new URL(base).host });
    return /action="(https?:\/\/[^/]+)\//.exec(page.body)?.[1] ?? page.status;
  };

  expect(await action(plain, 'http://quiz.lan:1234')).toBe('http://quiz.lan:1234');
  if (trusted) {
    // Without a port in the address, none is added.
    expect(await action(proxied, 'https://quiz.lan')).toBe('https://quiz.lan');
  }
});
