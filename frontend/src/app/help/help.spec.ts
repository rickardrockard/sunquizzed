import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { close, open, page, render, request, signedIn, until } from '../testing/harness';
import { useFakeSockets } from '../testing/live-server';
import en from './help.en.json';

const words = () => page.textContent!.replace(/\s+/g, ' ');
const press = async (selector: string) => {
  page.querySelector<HTMLElement>(selector)!.click();
  await render();
};

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(close);

describe('the manual', () => {
  it('shows every text by subject to anyone, and is linked beside the language button', async () => {
    await open('/manual');
    await until(() => expect(words()).toContain(en.privacy.title));

    for (const text of Object.values(en)) {
      expect(words()).toContain(text.title);
    }
    expect(page.querySelector('#timing')!.textContent).toBe(en.timing.title);
    expect(page.querySelector('nav a')!.getAttribute('href')).toBe('/manual#getting-started');
  });

  it.each([
    ['on', { google: true }, true],
    ['off', null, false],
  ])('tells of Google in the privacy text while it is %s', async (_, account, told) => {
    signedIn(account);
    await open('/manual');
    await until(() => expect(words()).toContain(en.privacy.title));
    await render();

    expect(words().includes(en.privacy.whenGoogle[0])).toBe(told);
  });

  it('is linked from the pages, in a tab of its own', async () => {
    await open('/play');

    const link = page.querySelector<HTMLElement>('app-language-choice a')!;
    expect(link.style.display).toBe('');
    expect(link.getAttribute('href')).toBe('/manual');
    expect(link.getAttribute('target')).toBe('_blank');
  });
});

describe('a running game', () => {
  it('has no link to the manual on the page of a player', async () => {
    localStorage.setItem('sunquizzed.token.player.482913', 'secret');
    useFakeSockets();
    await open('/play/482913');

    const link = page.querySelector<HTMLElement>('app-language-choice a')!;
    expect(link.style.display).toBe('none');
    vi.unstubAllGlobals();
  });
});

describe('a page inside a frame, as the screens of "Try" are', () => {
  it('has no link to the manual, which would lead away', async () => {
    vi.spyOn(window, 'parent', 'get').mockReturnValue({} as Window);
    await open('/play');

    const link = page.querySelector<HTMLElement>('app-language-choice a')!;
    expect(link.style.display).toBe('none');
    vi.restoreAllMocks();
  });
});

describe('a question mark', () => {
  const quiz = {
    id: 'q1',
    title: 'Huvudstäder',
    version: 1,
    updatedAt: '2026-12-31T10:00:00Z',
    timing: 'speed',
    playback: 'host',
    questions: [],
  };

  it('is named after its text, and opens it in a dialog that closes again', async () => {
    signedIn({ username: 'anna' });
    await open('/quizzes/q1');
    await until(() => request('GET', '/api/quizzes/q1').flush(quiz));
    const name = `[aria-label="Help: ${en.timing.title}"]`;
    await until(() => expect(page.querySelector(name)).not.toBeNull());

    await press(name);
    const dialog = page.querySelector('dialog')!;
    expect(dialog.textContent).toContain(en.timing.text[1]);
    expect(dialog.querySelector('a')!.getAttribute('href')).toBe('/manual#timing');

    await press('dialog .button.primary');
    expect(page.querySelector('dialog')).toBeNull();
  });
});
