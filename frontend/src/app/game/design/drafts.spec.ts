import { provideHttpClient } from '@angular/common/http';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { DRAFT_PAUSE, Drafts } from './drafts';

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
});
