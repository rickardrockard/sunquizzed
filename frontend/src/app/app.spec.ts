import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import en from '../../public/i18n/en.json';
import { App } from './app';
import { routes } from './app.routes';
import { provideTranslations } from './i18n/provide-translations';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let http: HttpTestingController;
  let page: HTMLElement;

  async function open(url: string): Promise<void> {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideTranslations(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement;
    await TestBed.inject(Router).navigateByUrl(url);
    await render();
  }

  // Not whenStable(): that waits for the request the test has yet to answer.
  async function render(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    // A guest, whenever a page asks.
    for (const asked of http.match('/api/account').filter((sent) => !sent.cancelled)) {
      asked.flush(null, { status: 204, statusText: 'No Content' });
    }
    // And one who may register.
    for (const asked of http.match('/api/registration').filter((sent) => !sent.cancelled)) {
      asked.flush(null, { status: 204, statusText: 'No Content' });
    }
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  async function answer(body: object | null, status = 200): Promise<void> {
    http.expectOne('/api/info').flush(body, { status, statusText: String(status) });
    await render();
  }

  async function loseConnection(): Promise<void> {
    http.expectOne('/api/info').error(new ProgressEvent('error'));
    await render();
  }

  const text = (selector: string) => page.querySelector(selector)?.textContent?.trim();
  const retryButton = () => page.querySelector<HTMLButtonElement>('[role=status] button');

  afterEach(() => http.verify());

  it('shows that it is loading', async () => {
    await open('/');

    expect(text('[role=status]')).toBe(en.start.loading);
    await answer({ message: 'Hi' });
  });

  it('greets with its own heading, and says nothing more once the server answers', async () => {
    await open('/');
    await answer({ message: 'Hello from the database' });

    expect(text('h1')).toBe(en.start.title);
    expect(text('[role=status]')).toBe('');
    expect(retryButton()).toBeNull();
  });

  it.each([
    ['the server fails', () => answer({ code: 'internal_error' }, 500), en.errors.internal_error],
    [
      'the database is down',
      () => answer({ code: 'database_unavailable' }, 503),
      en.errors.database_unavailable,
    ],
    ['the answer is not from the backend', () => answer(null, 502), en.errors.unavailable],
    ['the response has no message', () => answer({}), en.errors.unexpected],
    ['there is no connection', () => loseConnection(), en.errors.noAnswer],
  ])('shows an error when %s', async (_case, fail, explanation) => {
    await open('/');
    await fail();

    expect(text('h2')).toBe(en.errors.title);
    expect(page.textContent).toContain(explanation);
    expect(retryButton()?.textContent?.trim()).toBe(en.errors.retry);
  });

  it('leads to the quizzes', async () => {
    await open('/');
    await answer({ message: 'Hi' });

    expect(page.querySelector('a:not([target])')?.getAttribute('href')).toBe('/quizzes');
  });

  it('tries again on request and keeps the focus on the status', async () => {
    await open('/');
    await answer(null, 502);
    document.body.append(page);

    retryButton()?.click();
    await render();

    expect(document.activeElement).toBe(page.querySelector('[role=status]'));
    await answer({ message: 'Back again' });
    expect(text('[role=status]')).toBe('');
    expect(retryButton()).toBeNull();
    page.remove();
  });

  it('recovers by itself when the connection returns', async () => {
    await open('/');
    await loseConnection();

    window.dispatchEvent(new Event('online'));
    await render();
    await answer({ message: 'Back again' });

    expect(text('[role=status]')).toBe('');
    expect(retryButton()).toBeNull();
  });

  it('keeps a working page as it is when the connection returns', async () => {
    await open('/');
    await answer({ message: 'Hi' });

    window.dispatchEvent(new Event('online'));
    await render();

    http.expectNone('/api/info');
    expect(text('[role=status]')).toBe('');
  });

  it('takes its texts and title from the translation file', async () => {
    await open('/');
    await answer({ message: 'Hi' });

    TestBed.inject(TranslateService).setTranslation('en', {
      app: { title: 'Changed title' },
      start: { title: 'Changed heading' },
    });
    await render();

    expect(text('h1')).toBe('Changed heading');
    expect(document.title).toBe('Changed title');
    expect(document.documentElement.lang).toBe('en');
  });

  it('shows another language from its file, with English for missing texts', async () => {
    await open('/');
    await answer(null, 500);

    TestBed.inject(TranslateService).use('sv');
    http.expectOne('i18n/sv.json').flush({ start: { title: 'Välkommen' } });
    await render();

    expect(text('h1')).toBe('Välkommen');
    expect(text('h2')).toBe(en.errors.title);
    expect(document.documentElement.lang).toBe('sv');
  });

  it('stays in English when the file for another language cannot be fetched', async () => {
    await open('/');
    await answer({ message: 'Hi' });
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    TestBed.inject(TranslateService).use('sv');
    // The first attempt and two retries.
    for (let attempt = 0; attempt < 3; attempt++) {
      http.expectOne('i18n/sv.json').error(new ProgressEvent('error'));
      await vi.advanceTimersByTimeAsync(500);
    }
    fixture.detectChanges();
    vi.useRealTimers();
    vi.restoreAllMocks();

    expect(text('h1')).toBe(en.start.title);
    expect(document.documentElement.lang).toBe('en');
  });

  it('has a page for unknown addresses, with a way back', async () => {
    await open('/no/such/page');

    expect(text('h1')).toBe(en.notFound.title);
    expect(page.querySelector('a:not([target])')?.getAttribute('href')).toBe('/');
  });
});

// The testing backend ignores timeouts, so this uses the real one with a fetch that never answers.
describe('App with a server that does not answer', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows an error after 10 seconds', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_url: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(signal.reason)),
        ),
    );
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideTranslations()],
    });
    const fixture = TestBed.createComponent(App);
    const page: HTMLElement = fixture.nativeElement;
    await TestBed.inject(Router).navigateByUrl('/');
    const after = async (milliseconds: number) => {
      await vi.advanceTimersByTimeAsync(milliseconds);
      fixture.detectChanges();
    };

    await after(9_000);
    expect(page.textContent).toContain(en.start.loading);

    await after(1_000);
    expect(page.querySelector('h2')?.textContent).toBe(en.errors.title);
    expect(page.textContent).toContain(en.errors.noAnswer);
  });
});
