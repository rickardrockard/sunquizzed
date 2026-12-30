import en from '../../../public/i18n/en.json';
import { button, close, open, page, press, render } from '../testing/harness';
import { FakeSocket, accept, refuse, send, socket, useFakeSockets } from '../testing/live-server';

const PIN = '482913';
const heading = () => page.querySelector('h1')?.textContent?.trim();
const later = () => new Promise((resolve) => setTimeout(resolve, 2500));

describe('A token with as many connections as it may have', () => {
  beforeEach(() => {
    useFakeSockets();
    localStorage.clear();
  });
  afterEach(() => {
    close();
    vi.unstubAllGlobals();
  });

  async function refused(url: string, key: string): Promise<void> {
    localStorage.setItem(key, 'secret');
    await open(url);
    await refuse('too_many_connections');
  }

  it.each([
    ['a player', `/play/${PIN}`, `sunquizzed.token.player.${PIN}`],
    ['the host', `/host/${PIN}`, `sunquizzed.token.host.${PIN}`],
    ['the answers', `/host/${PIN}/answers`, `sunquizzed.token.host.${PIN}`],
  ])('tells %s what to do, and tries only when asked', async (_who, url, key) => {
    await refused(url, key);

    expect(heading()).toBe(en.game.notConnected);
    expect(page.textContent).toContain(en.errors.too_many_connections);
    await later();
    await render();
    expect(FakeSocket.all.length).toBe(1);
    // Still in the game.
    expect(localStorage.getItem(key)).toBe('secret');

    await press(en.errors.retry);
    expect(FakeSocket.all.length).toBe(2);
    await accept();
    expect(socket().header('passcode')).toBe('secret');
    expect(page.textContent).not.toContain(en.errors.too_many_connections);
  });

  it('keeps what was shown when a reconnection is refused', async () => {
    localStorage.setItem(`sunquizzed.token.player.${PIN}`, 'secret');
    await open(`/play/${PIN}`);
    await accept();
    await send({ me: { nickname: 'Åsa', points: 0, rank: 1 } });
    socket().close();
    await later();
    await refuse('too_many_connections');

    expect(page.textContent).toContain('Åsa');
    expect(page.textContent).toContain(en.errors.too_many_connections);
    expect(page.textContent).not.toContain(en.game.lost);

    await press(en.errors.retry);
    await accept();
    await send({ me: { nickname: 'Åsa', points: 0, rank: 1 } });
    expect(() => button(en.errors.retry)).toThrow();
  });
});
