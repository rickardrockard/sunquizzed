import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GLANCE } from '../game/settle';
import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import en from '../../../public/i18n/en.json';
import sv from '../../../public/i18n/sv.json';
import { REQUEST_TIMEOUT } from '../api/problem';
import { GameState } from '../game/game-state';
import { close, open, page, press, render, request } from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { question, trueOrFalse } from '../testing/questions';
import { preferredLanguage } from './languages';
import { FIRST_WAIT, provideTranslations } from './provide-translations';

const PIN = '482913';
const heading = () => page.querySelector('h1')?.textContent?.trim();
const browserSpeaks = (...tags: string[]) =>
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(tags);

/** Answers the fetch of the Swedish texts, which is made once for each test. */
async function fetched(): Promise<void> {
  request('GET', 'i18n/sv.json').flush(sv);
  await render();
}

let revision = 0;
async function playing(next: Partial<GameState> = {}): Promise<void> {
  localStorage.setItem(`sunquizzed.token.player.${PIN}`, 'secret');
  await open(`/play/${PIN}`);
  await accept();
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: question(true),
    playing: true,
    me: { nickname: 'Åsa', points: 3010, rank: 3 },
    ...next,
  });
}

describe('The first language', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('follows the browser until one is chosen', () => {
    browserSpeaks('de-DE', 'sv-SE', 'en-US');
    expect(preferredLanguage()).toBe('sv');
    browserSpeaks('de-DE');
    expect(preferredLanguage()).toBe('en');
    localStorage.setItem('sunquizzed.language', 'sv');
    expect(preferredLanguage()).toBe('sv');
  });

  it.each(['', 'klingon', 'null', '{"sv"}'])(
    'is the browser’s when what is stored is no language (%s)',
    (stored) => {
      browserSpeaks('sv-SE');
      localStorage.setItem('sunquizzed.language', stored);
      expect(preferredLanguage()).toBe('sv');
    },
  );
});

describe('The fetch of the first language', () => {
  let translate: TranslateService;
  let server: HttpTestingController;
  let started: boolean;

  beforeEach(() => {
    localStorage.clear();
    browserSpeaks('sv');
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideTranslations(), provideHttpClientTesting()],
    });
    started = false;
    void TestBed.inject(ApplicationInitStatus).donePromise.then(() => (started = true));
    translate = TestBed.inject(TranslateService);
    server = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  const fetch = () => server.expectOne('i18n/sv.json');
  const after = (time: number) => vi.advanceTimersByTimeAsync(time);

  it('is waited for before the app starts', async () => {
    await after(FIRST_WAIT - 1);
    expect(started).toBe(false);

    fetch().flush(sv);
    await after(0);

    expect(started).toBe(true);
    expect(translate.currentLang()).toBe('sv');
  });

  it('lets the app start in English when it fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (let attempt = 0; attempt < 3; attempt++) {
      fetch().error(new ProgressEvent('error'));
      await after(500);
    }

    expect(started).toBe(true);
    expect(translate.currentLang()).toBe('en');
  });

  it('is waited for a few seconds only, and counts when it arrives later', async () => {
    const slow = fetch();
    await after(FIRST_WAIT);
    expect(started).toBe(true);
    expect(translate.currentLang()).toBe('en');

    slow.flush(sv);
    await after(0);
    expect(translate.currentLang()).toBe('sv');
  });

  it('is given up after a time, and made again for the next change', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const hanging = fetch();
    await after(REQUEST_TIMEOUT);
    expect(hanging.cancelled).toBe(true);

    translate.use('sv');
    fetch().flush(sv);
    await after(0);

    expect(translate.currentLang()).toBe('sv');
  });
});

describe('The language of a page', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useFakeSockets();
    revision = 0;
  });

  afterEach(() => {
    close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('is that of a Swedish browser from the start, in the page, its title and lang', async () => {
    browserSpeaks('sv-SE');
    await open('/no/such/page');
    await fetched();

    expect(heading()).toBe(sv.notFound.title);
    expect(document.documentElement.lang).toBe('sv');
    expect(document.title).toBe(`${sv.notFound.title} · Sunquizzed`);
  });

  it('can be changed on the page, and is remembered', async () => {
    await open('/no/such/page');

    await press('Svenska');
    await fetched();

    expect(heading()).toBe(sv.notFound.title);
    expect(document.documentElement.lang).toBe('sv');
    expect(document.title).toBe(`${sv.notFound.title} · Sunquizzed`);
    expect(preferredLanguage()).toBe('sv');

    await press('English');
    expect(heading()).toBe(en.notFound.title);
    expect(preferredLanguage()).toBe('en');
  });

  it('says so when its texts cannot be fetched, and stays', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await open('/no/such/page');

    await press('Svenska');
    // Tried three times.
    for (let attempt = 0; attempt < 3; attempt++) {
      const fetch = await vi.waitFor(() => request('GET', 'i18n/sv.json'), { timeout: 2000 });
      fetch.error(new ProgressEvent('error'));
    }
    await render();

    expect(heading()).toBe(en.notFound.title);
    expect(page.querySelector('[role=alert]')!.textContent).toContain(en.language.failed);

    // Back on the button, without scrolling what is being read out of sight.
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    page.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    await render();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(document.activeElement?.textContent?.trim()).toBe(en.language.title);
  });

  it('changes during a question without losing what was picked', async () => {
    await playing();
    const options = () => [...page.querySelectorAll<HTMLButtonElement>('button.answer')];
    // Options that have just appeared take no press.
    await new Promise((resolve) => setTimeout(resolve, GLANCE + 50));
    options()[0].click();
    await render();

    await press('Svenska');
    await fetched();

    expect(page.textContent).toContain(sv.answer.selectAll);
    // Quiz content is as the host wrote it.
    expect(heading()).toBe('Capitals?');
    expect(options()[0].textContent).toContain('Oslo');
    expect(options()[0].getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('.bar button')!.textContent!.trim()).toBe(sv.answer.sendOne);
    // And numbers as Swedish writes them, with a space.
    expect(page.textContent).toMatch(/3\s010 poäng/);
  });

  it('translates the options True and False', async () => {
    browserSpeaks('sv');
    await playing({ question: trueOrFalse });
    await fetched();

    const texts = sv.questionType['aa69e2f4-b35f-41c8-ab8b-4b4d17367812'].options;
    expect(page.textContent).toContain(texts.true);
    expect(page.textContent).toContain(texts.false);
  });

  it.each([
    [2, '2:a'],
    [3, '3:e'],
    [12, '12:e'],
  ])('writes place %i as Swedish does', async (rank, place) => {
    browserSpeaks('sv');
    await playing({ state: 'FINISHED', me: { nickname: 'Åsa', points: 10, rank } });
    await fetched();

    expect(heading()).toBe(sv.final.placed.replace('{{place}}', place));
  });
});
