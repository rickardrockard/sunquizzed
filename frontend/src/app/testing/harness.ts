import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { vi } from 'vitest';
import { App } from '../app';
import { NewQuestion } from '../quizzes/new-question';
import { routes } from '../app.routes';
import { provideTranslations } from '../i18n/provide-translations';

/** The whole app in the document, with a server the test answers for. */

export let fixture: ComponentFixture<App>;
export let http: HttpTestingController;
export let page: HTMLElement;
/** What `/api/account` says when a page asks: null for a guest, undefined to leave it to the test. */
let account: object | null | undefined = null;

export function signedIn(as: object | null | undefined): void {
  account = as;
}

/** What `/api/games` says to a logged-in user; undefined to leave it to the test. */
let games: object[] | undefined = [];

export function running(listed: object[] | undefined): void {
  games = listed;
}

/** What `/api/registration` says: null for yes, a code for no, undefined to leave it to the test. */
let registration: string | null | undefined = null;

export function registers(code: string | null | undefined): void {
  registration = code;
}

/** What `/api/invites` says to a logged-in user; undefined to leave it to the test. */
let invites: object | undefined = { left: 0, invites: [] };

export function handsOut(own: object | undefined): void {
  invites = own;
}

/** What `/api/ready-quizzes` says; undefined to leave it to the test. */
let ready: object[] | undefined = [];

export function comesWith(quizzes: object[] | undefined): void {
  ready = quizzes;
}

function answerReady(): void {
  if (ready === undefined) {
    return;
  }
  const asks = (request: { url: string; method: string }) =>
    request.method === 'GET' && request.url === '/api/ready-quizzes';
  for (const sent of http.match(asks).filter((each) => !each.cancelled)) {
    sent.flush({ quizzes: ready });
  }
}

/** What `/api/practice/best` says; undefined to leave it to the test. */
let practised: object[] | undefined = [];

export function hasPractised(best: object[] | undefined): void {
  practised = best;
}

function answerBest(): void {
  if (practised === undefined) {
    return;
  }
  const asks = (request: { url: string; method: string }) =>
    request.method === 'GET' && request.url === '/api/practice/best';
  for (const sent of http.match(asks).filter((each) => !each.cancelled)) {
    sent.flush({ best: practised });
  }
}

/** What `/api/info` says to a page in the shell; undefined to leave it to the test. */
let version: string | undefined = '1.2.0';

export function runs(as: string | undefined): void {
  version = as;
}

// Only in the shell: the start page's own tests answer for themselves.
function answerInfo(): void {
  if (version === undefined || !page.querySelector('app-shell')) {
    return;
  }
  const asks = (request: { url: string; method: string }) =>
    request.method === 'GET' && request.url === '/api/info';
  for (const sent of http.match(asks).filter((each) => !each.cancelled)) {
    sent.flush({ message: 'Welcome to Sunquizzed', version });
  }
}

function answerInvites(): void {
  if (invites === undefined || !account) {
    return;
  }
  const asks = (request: { url: string; method: string }) =>
    request.method === 'GET' && request.url === '/api/invites';
  for (const sent of http.match(asks).filter((each) => !each.cancelled)) {
    sent.flush(invites);
  }
}

function answerRegistration(): void {
  if (registration === undefined) {
    return;
  }
  const asks = (request: { url: string; method: string }) =>
    request.method === 'GET' && request.url === '/api/registration';
  for (const sent of http.match(asks).filter((each) => !each.cancelled)) {
    if (registration === null) {
      sent.flush(null, { status: 204, statusText: 'No Content' });
    } else {
      sent.flush({ code: registration }, { status: 403, statusText: 'Forbidden' });
    }
  }
}

function answerGames(): void {
  if (games === undefined) {
    return;
  }
  const open = (request: { url: string; method: string }) =>
    request.method === 'GET' && request.url === '/api/games';
  for (const sent of http.match(open).filter((each) => !each.cancelled)) {
    if (account) {
      sent.flush({ games });
    } else {
      sent.flush({ code: 'login_required' }, { status: 401, statusText: 'Unauthorized' });
    }
  }
}

function answerAccount(): void {
  if (account === undefined) {
    return;
  }
  const asks = (request: { url: string; method: string }) =>
    request.method === 'GET' && request.url === '/api/account';
  for (const sent of http.match(asks).filter((each) => !each.cancelled)) {
    sent.flush(account, { status: account === null ? 204 : 200, statusText: 'OK' });
  }
}

export async function open(url: string): Promise<void> {
  // As on a phone that has fetched them: a turn of `render` is too short to load a module.
  await import('../play/game-views');
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes, withComponentInputBinding()),
      provideTranslations(),
      provideHttpClientTesting(),
    ],
  });
  http = TestBed.inject(HttpTestingController);
  fixture = TestBed.createComponent(App);
  page = fixture.nativeElement;
  // In the document, so that focus works.
  document.body.append(page);
  await TestBed.inject(Router).navigateByUrl(url);
  await render();
}

export function close(): void {
  account = null;
  games = [];
  registration = null;
  invites = { left: 0, invites: [] };
  ready = [];
  practised = [];
  version = '1.2.0';
  page.remove();
  // Reset even when a check below fails, so that one failure does not fail the tests after it.
  try {
    http.verify({ ignoreCancelled: true });
  } finally {
    TestBed.resetTestingModule();
  }
}

// Not whenStable(): that waits for the request the test has yet to answer.
export async function render(): Promise<void> {
  for (let round = 0; round < 2; round++) {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    answerAccount();
    answerGames();
    answerRegistration();
    answerInvites();
    answerReady();
    answerBest();
    answerInfo();
  }
  fixture.detectChanges();
}

/**
 * Renders until `check` passes, and once more for what that page then asks for. For a page that is
 * loaded when first asked for and that something in the app leads to: no fixed number of turns
 * brings it.
 */
export async function until(check: () => void): Promise<void> {
  await vi.waitFor(async () => {
    await render();
    check();
  });
  await render();
}

export function request(method: string, url: string): TestRequest {
  return http.expectOne((r) => r.method === method && r.urlWithParams === url);
}

export async function answer(method: string, url: string, body: object | null, status = 200) {
  request(method, url).flush(body, { status, statusText: String(status) });
  await render();
}

export async function loseConnection(method: string, url: string) {
  request(method, url).error(new ProgressEvent('error'));
  await render();
}

export function button(name: string): HTMLButtonElement {
  const found = [...page.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
  );
  if (!found) {
    throw new Error(`No button "${name}"`);
  }
  return found;
}

export async function press(name: string): Promise<void> {
  button(name).click();
  await render();
}

/** What the studio asks of the quiz's page for a question of the old kind, after "Add question". */
export async function addOld(): Promise<void> {
  TestBed.inject(NewQuestion).type.set('');
  await render();
}

export async function type(selector: string, value: string): Promise<void> {
  const input = page.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  await render();
}

export const filled = (text: string, values: Record<string, unknown>) =>
  text.replace(/{{(\w+)}}/g, (_match, key) => String(values[key]));
