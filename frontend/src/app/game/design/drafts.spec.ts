import { provideHttpClient } from '@angular/common/http';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { DRAFT_PAUSE, Drafts } from './drafts';

const HURRIED = 600;

const URL = '/api/games/482913/draft';
const draft = (answer: string) => ({ pin: '482913', token: 't', questionNumber: 2, answer });

describe('drafts', () => {
  let http: HttpTestingController;
  let drafts: Drafts;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    drafts = new Drafts(TestBed.inject(HttpClient));
  });

  afterEach(() => {
    drafts.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const sent = () => {
    const request = http.expectOne(URL);
    request.flush(null, { status: 204, statusText: 'No Content' });
    return request.request.body;
  };

  it('are sent at most once a second, the last one', () => {
    drafts.keep(draft('a'));
    expect(sent()).toEqual({ questionNumber: 2, answer: 'a' });
    drafts.keep(draft('b'));
    drafts.keep(draft('c'));
    vi.advanceTimersByTime(DRAFT_PAUSE - 1);
    http.expectNone(URL);
    vi.advanceTimersByTime(1);
    expect(sent().answer).toBe('c');
  });

  const lost = () => http.expectOne(URL).error(new ProgressEvent('error'));

  it('are tried again until the server has answered, but not after the answer is sent', () => {
    drafts.keep(draft('a'));
    lost();
    vi.advanceTimersByTime(DRAFT_PAUSE);
    lost();
    vi.advanceTimersByTime(DRAFT_PAUSE);
    expect(sent().answer).toBe('a');
    vi.advanceTimersByTime(DRAFT_PAUSE);
    http.expectNone(URL);
    drafts.keep(draft('b'));
    const request = http.expectOne(URL);
    drafts.cancel();
    request.error(new ProgressEvent('error'));
    vi.advanceTimersByTime(DRAFT_PAUSE * 2);
    http.expectNone(URL);
  });

  it('end with the last one when two were on their way at once', () => {
    const hide = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    drafts.keep(draft('a'));
    const first = http.expectOne(URL);
    drafts.keep(draft('b'));
    document.dispatchEvent(new Event('visibilitychange'));
    hide.mockReturnValue('visible');
    sent();
    first.flush(null, { status: 204, statusText: 'No Content' });
    vi.advanceTimersByTime(DRAFT_PAUSE);
    expect(sent().answer).toBe('b');
    http.expectNone(URL);
  });

  it('are sent at once when the page is about to be hidden, and not after the answer', () => {
    drafts.keep(draft('a'));
    sent();
    drafts.keep(draft('b'));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sent().answer).toBe('b');
    drafts.keep(draft('c'));
    drafts.cancel();
    vi.advanceTimersByTime(DRAFT_PAUSE * 2);
    http.expectNone(URL);
  });

  it('do not wait for the pause past the end of the clock, and come closer near it', () => {
    drafts = new Drafts(TestBed.inject(HttpClient), undefined, 5000);
    drafts.closes(Date.now() + 10_000);
    drafts.keep(draft('a'));
    sent();
    vi.advanceTimersByTime(6000);
    drafts.keep(draft('b'));
    sent();
    // 3 s before the end, within the pause: it goes 1.5 s before.
    vi.advanceTimersByTime(1000);
    drafts.keep(draft('c'));
    vi.advanceTimersByTime(1499);
    http.expectNone(URL);
    vi.advanceTimersByTime(1);
    expect(sent().answer).toBe('c');
    drafts.keep(draft('d'));
    vi.advanceTimersByTime(HURRIED - 1);
    http.expectNone(URL);
    vi.advanceTimersByTime(1);
    expect(sent().answer).toBe('d');
  });

  it('wait as before where there is no clock', () => {
    drafts.closes(null);
    drafts.keep(draft('a'));
    sent();
    drafts.keep(draft('b'));
    vi.advanceTimersByTime(DRAFT_PAUSE - 1);
    http.expectNone(URL);
    vi.advanceTimersByTime(1);
    expect(sent().answer).toBe('b');
  });
});
