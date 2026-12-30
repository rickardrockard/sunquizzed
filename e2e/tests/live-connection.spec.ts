import { lookup } from 'node:dns/promises';
import { expect } from '@playwright/test';
import { createGame, subscribe, type TestGame } from '../live-game';
import { test } from '../host';

let game: TestGame;

test.afterEach(async () => {
  await game.remove();
});

// How a phone on the local network opens the app: by IP address, over plain http.
test('a page opened by IP address over http connects to its game', async ({
  page,
  request,
  baseURL,
}) => {
  game = await createGame(request);
  const address = new URL(baseURL!);
  address.hostname = (await lookup(address.hostname, { family: 4 })).address;

  await page.goto(address.href);
  const { url, state } = await subscribe(page, game.host);

  expect(url).toBe(`ws://${address.host}/api/live`);
  expect(state.role).toBe('host');
});
