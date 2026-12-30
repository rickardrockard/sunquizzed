import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { GameTokens } from '../game/game-tokens';
import { ANSWER_LIMIT } from '../play/join-form';
import { Accounts } from './accounts';
import en from '../../../public/i18n/en.json';
import hostTexts from '../host/texts.en.json';
import sv from '../../../public/i18n/sv.json';
import editorTexts from '../quizzes/texts.en.json';
import {
  answer,
  button,
  close,
  filled,
  http,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  running,
  signedIn,
  type,
} from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import lazy from './texts.en.json';

const PIN = '482913';
const JOIN = `/api/games/${PIN}/players`;
const anna = { username: 'anna' };
const lapsed = { lapsed: true };
const HOST_TOKEN = 'sunquizzed.token.host.111111';
const PLAYER_TOKEN = `sunquizzed.token.player.222222`;

const startPage = async (account: object | null) => {
  signedIn(account);
  await open('/');
  await answer('GET', '/api/info', { message: 'Hi' });
};

const loginLinks = () => [...page.querySelectorAll<HTMLAnchorElement>('a[href^="/api/login"]')];
const loginAt = (returnTo: string, language = 'en') =>
  `/api/login/keycloak?returnTo=${encodeURIComponent(returnTo)}&language=${language}`;
const buttons = () => [...page.querySelectorAll('button')].map((each) => each.textContent?.trim());
const alerts = () =>
  [...page.querySelectorAll('[role=alert]')].map((each) => each.textContent?.trim()).join(' ');
const go = async (url: string) => {
  // Over once the page is there, which is loaded when it is first asked for.
  await TestBed.inject(Router).navigateByUrl(url);
  await render();
  for (const info of http.match('/api/info')) {
    info.flush({ message: 'Hi' });
  }
  await render();
};

const nickname = () => page.querySelector<HTMLInputElement>('#nickname')!;

async function submit() {
  page.querySelector<HTMLFormElement>('form')!.requestSubmit();
  await render();
}

beforeAll(() => {
  // jsdom has the element but not its methods, as in the host's tests.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(close);

describe('Start page, about the account', () => {
  it('has the PIN and the way to the quizzes before the server has said who this is', async () => {
    signedIn(undefined);
    await open('/');
    await answer('GET', '/api/info', { message: 'Hi' });
    const join = button(en.join.submit);
    const quizzes = page.querySelector('a[href="/quizzes"]')!;

    expect(loginLinks()).toEqual([]);
    expect(page.textContent).toContain(en.start.loading);
    await answer('GET', '/api/account', anna);

    // What comes with the answer comes after both.
    const logOut = button(en.account.logOut);
    for (const control of [join, quizzes]) {
      expect(control.compareDocumentPosition(logOut)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
  });

  it('tells a guest what logging in gives, and that players need no account', async () => {
    await startPage(null);

    expect(page.textContent).toContain(en.start.guest);
    expect(loginLinks().map((link) => link.getAttribute('href'))).toEqual([loginAt('/')]);
    expect(buttons()).not.toContain(en.account.logOut);
  });

  it('logs in on Keycloak’s pages in the language of the app', async () => {
    await startPage(null);

    await press('Svenska');
    await answer('GET', 'i18n/sv.json', sv);

    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt('/', 'sv'));
    localStorage.clear();
  });

  it('logs out, and forgets the games that this browser was in', async () => {
    localStorage.setItem(HOST_TOKEN, 'host');
    localStorage.setItem(PLAYER_TOKEN, 'player');
    localStorage.setItem('other', 'kept');
    await startPage(anna);
    expect(page.textContent).toContain(filled(en.account.loggedInAs, { name: 'anna' }));

    await press(en.account.logOut);
    expect(page.textContent).toContain(en.account.loggingOut);
    await press(en.account.logOut);
    await answer('POST', '/api/logout', null, 204);

    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
    expect(localStorage.getItem(PLAYER_TOKEN)).toBeNull();
    expect(localStorage.getItem('other')).toBe('kept');
    expect(page.textContent).toContain(en.account.loggedOut);
    expect(loginLinks()).toHaveLength(1);
    expect(buttons()).not.toContain(en.account.logOut);
  });

  it('offers both to log in and to log out when the login has lapsed', async () => {
    await startPage(lapsed);

    expect(page.textContent).toContain(en.account.lapsed);
    expect(loginLinks()[0].textContent?.trim()).toBe(en.account.logIn);
    expect(buttons()).toContain(en.account.logOut);
  });

  it('counts a logout whose answer was lost as done when the server says guest', async () => {
    localStorage.setItem(HOST_TOKEN, 'host');
    await startPage(anna);
    signedIn(null);

    await press(en.account.logOut);
    await loseConnection('POST', '/api/logout');

    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
    expect(page.textContent).toContain(en.account.loggedOut);
    expect(alerts()).not.toContain(en.account.logoutFailed);
  });

  it('forgets the games when the logout is asked for, and finishes it on another page', async () => {
    localStorage.setItem(HOST_TOKEN, 'host');
    localStorage.setItem(PLAYER_TOKEN, 'player');
    sessionStorage.setItem('sunquizzed.joinDraft', '{"pin":"1","nickname":"A","joinId":"x"}');
    await startPage(anna);

    await press(en.account.logOut);
    // Whatever becomes of the answer, and of this page: nothing is left behind.
    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
    expect(localStorage.getItem(PLAYER_TOKEN)).toBeNull();
    expect(sessionStorage.getItem('sunquizzed.joinDraft')).toBeNull();
    const logout = request('POST', '/api/logout');
    await go('/quizzes');

    expect(logout.cancelled).toBe(false);
    await answer('GET', '/api/quizzes', { quizzes: [] });
    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
  });

  it('takes a game from this tab when another one has logged out', async () => {
    const tokens = TestBed.inject(GameTokens);
    tokens.set('host', '111111', 'host');

    localStorage.removeItem(HOST_TOKEN);

    expect(tokens.get('host', '111111')).toBeNull();
    expect(tokens.hosted()).toEqual([]);
  });

  it('asks again who this is when it is opened later', async () => {
    await startPage(anna);
    await go('/quizzes');
    signedIn(null);

    await go('/');

    expect(page.textContent).toContain(en.start.guest);
  });

  it('shows a failed logout as failed, and keeps the games', async () => {
    localStorage.setItem(PLAYER_TOKEN, 'player');
    await startPage(anna);

    await press(en.account.logOut);
    await answer('POST', '/api/logout', { code: 'login_unavailable' }, 503);

    expect(alerts()).toContain(en.account.logoutFailed);
    expect(alerts()).toContain(en.errors.login_unavailable);
    expect(page.textContent).toContain(filled(en.account.loggedInAs, { name: 'anna' }));
    expect(localStorage.getItem(PLAYER_TOKEN)).toBe('player');
  });

  it('asks who this is when the answer to a logout was lost', async () => {
    await startPage(anna);
    signedIn(lapsed);

    await press(en.account.logOut);
    await loseConnection('POST', '/api/logout');

    expect(alerts()).toContain(en.account.logoutFailed);
    expect(page.textContent).toContain(en.account.lapsed);
  });

  it('says when it cannot be told who this is, and tries again', async () => {
    signedIn(undefined);
    await open('/');
    await answer('GET', '/api/info', { message: 'Hi' });
    await answer('GET', '/api/account', { code: 'database_unavailable' }, 503);
    expect(page.textContent).toContain(en.errors.database_unavailable);

    signedIn(null);
    await press(en.errors.retry);

    expect(page.textContent).toContain(en.start.guest);
    expect(page.textContent).not.toContain(en.errors.database_unavailable);
  });

  it('says that a login did not work', async () => {
    await open('/?login=failed');
    await answer('GET', '/api/info', { message: 'Hi' });

    expect(alerts()).toContain(en.account.loginFailed);
    // Logging in again leads to the start page, not back to the message.
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt('/'));
  });

  it('asks for a little patience when too many are logging in', async () => {
    await open('/?login=busy');
    await answer('GET', '/api/info', { message: 'Hi' });

    expect(alerts()).toContain(lazy.account.loginBusy);
    expect(page.textContent).not.toContain(en.account.loginFailed);
  });
});

describe('Joining, about the account', () => {
  const join = async (account: object | null) => {
    signedIn(account);
    await open(`/play/${PIN}`);
    await type('#nickname', 'Åsa');
  };

  it('tells a guest that none is needed, and joins as a guest', async () => {
    await join(null);

    expect(page.textContent).toContain(en.join.guest);
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt(`/play/${PIN}`));
    await submit();

    expect(request('POST', JOIN).request.body).not.toHaveProperty('asAccount');
  });

  it('says who is logged in, and joins as that account', async () => {
    await join(anna);

    expect(page.textContent).toContain(filled(en.account.loggedInAs, { name: 'anna' }));
    await submit();

    expect(request('POST', JOIN).request.body).toEqual(
      expect.objectContaining({ nickname: 'Åsa', asAccount: true }),
    );
  });

  it('offers to log in before joining when the login has lapsed', async () => {
    await join(lapsed);

    expect(page.textContent).toContain(en.join.lapsed);
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt(`/play/${PIN}`));
    await submit();

    expect(request('POST', JOIN).request.body).not.toHaveProperty('asAccount');
  });

  it('keeps the nickname for the page that the login leads back to', async () => {
    await join(null);
    loginLinks()[0].addEventListener('click', (event) => event.preventDefault());

    loginLinks()[0].click();

    TestBed.resetTestingModule();
    page.remove();
    await open(`/play/${PIN}`);
    expect(nickname().value).toBe('Åsa');
  });

  it('sends the same id after the answer was lost and the player went to log in', async () => {
    await join(null);
    await submit();
    const first = request('POST', JOIN);
    first.error(new ProgressEvent('error'));
    await render();
    loginLinks()[0].addEventListener('click', (event) => event.preventDefault());
    loginLinks()[0].click();

    TestBed.resetTestingModule();
    page.remove();
    signedIn(anna);
    await open(`/play/${PIN}`);
    await submit();

    const again = request('POST', JOIN).request.body;
    expect(again.joinId).toBe(first.request.body.joinId);
    expect(again.asAccount).toBe(true);
  });

  it('asks again who this is when it is opened later', async () => {
    await join(anna);
    await go('/');
    signedIn(null);

    await go(`/play/${PIN}`);

    expect(page.textContent).toContain(en.join.guest);
  });

  it('joins as a guest when chosen, until the page shows someone as logged in again', async () => {
    await join(anna);
    await submit();
    // The server has not yet said who this is: the page still has the old answer.
    signedIn(undefined);
    request('POST', JOIN).flush({ code: 'login_required' }, { status: 401, statusText: 'No' });
    await render();

    await press(en.join.asGuest);
    const guest = request('POST', JOIN);
    expect(guest.request.body).not.toHaveProperty('asAccount');
    guest.error(new ProgressEvent('error'));
    await render();

    // Another tab has logged in, and the answer comes.
    signedIn(anna);
    await render();
    expect(page.textContent).toContain(filled(en.account.loggedInAs, { name: 'anna' }));
    await submit();

    expect(request('POST', JOIN).request.body.asAccount).toBe(true);
  });

  it('asks what to do when the login has ended, and never makes a guest by itself', async () => {
    await join(anna);
    await submit();
    signedIn(lapsed);
    const refused = request('POST', JOIN);
    refused.flush({ code: 'login_required' }, { status: 401, statusText: 'Unauthorized' });
    await render();

    expect(alerts()).toContain(en.join.loginEnded);
    expect(buttons()).not.toContain(en.join.submit);
    expect(loginLinks().map((link) => link.getAttribute('href'))).toEqual([
      loginAt(`/play/${PIN}`),
    ]);
    // Enter in the field is no choice.
    await submit();
    http.expectNone(JOIN);

    await press(en.join.asGuest);

    const again = request('POST', JOIN).request.body;
    expect(again).not.toHaveProperty('asAccount');
    expect(again.joinId).toBe(refused.request.body.joinId);
    expect(buttons()).toContain(en.join.submit);
  });
});

describe('A page that needs login', () => {
  const refused = (url: string) => answer('GET', url, { code: 'login_required' }, 401);

  it('leads to the login and back to the quizzes', async () => {
    await open('/quizzes');
    // Nothing to write in before it is known that there is someone to write it.
    expect(page.querySelector('app-title-form')?.classList).toContain('unseen');
    await refused('/api/quizzes');

    expect(page.textContent).toContain(en.loginPrompt.text);
    expect(page.querySelector('#new-title')).toBeNull();
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt('/quizzes'));
    expect(loginLinks()[0].getAttribute('target')).toBeNull();
  });

  it('leads to the login and back to the same quiz', async () => {
    await open('/quizzes/q1');
    await answer('GET', '/api/question-types', { questionTypes: [] });
    await refused('/api/quizzes/q1');

    expect(page.textContent).toContain(en.loginPrompt.text);
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt('/quizzes/q1'));
  });

  it('keeps a typed title when the login ended, and offers to log in in a new tab', async () => {
    await open('/quizzes');
    await answer('GET', '/api/quizzes', { quizzes: [] });

    await type('#new-title', 'Djur');
    await press(en.quizzes.create);
    await answer('POST', '/api/quizzes', { code: 'login_required' }, 401);

    expect(alerts()).toContain(en.errors.login_required);
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt('/login/done'));
    expect(loginLinks()[0].getAttribute('target')).toBe('_blank');
    expect(page.querySelector<HTMLInputElement>('#new-title')!.value).toBe('Djur');
  });

  it('ends a login made in a new tab with what to do next', async () => {
    await open('/login/done');

    expect(page.querySelector('h1')?.textContent?.trim()).toBe(en.loggedIn.title);
    expect(page.textContent).toContain(en.loggedIn.text);
    expect(TestBed.inject(Router).url).toBe('/login/done');
  });
});

describe('A page of one user’s quizzes, when the tab comes back into view', () => {
  const quizzes = {
    quizzes: [
      { id: 'q1', title: 'Djur', version: 1, updatedAt: '2026-12-27T10:15:30Z', questionCount: 0 },
    ],
  };
  const quiz = { ...quizzes.quizzes[0], questions: [] };
  const bo = { username: 'bo' };

  const comeBack = async (account: object | null) => {
    signedIn(account);
    window.dispatchEvent(new Event('focus'));
    await render();
  };
  const hidden = (selector: string) => !!page.querySelector(selector)!.closest('[hidden]');
  const card = () => page.querySelector('main.hero')?.textContent;
  const openList = async () => {
    signedIn(anna);
    await open('/quizzes');
    await answer('GET', '/api/quizzes', quizzes);
  };

  it('stays as it is for the same user', async () => {
    await openList();

    await comeBack(anna);

    expect(hidden('h2')).toBe(false);
    expect(card()).toBeUndefined();
  });

  it('hides the quizzes from another user, and shows them to the owner again', async () => {
    await openList();

    await comeBack(bo);

    expect(hidden('h2')).toBe(true);
    expect(card()).toContain(en.away.otherUser);
    expect(card()).toContain(filled(en.away.otherText, { name: 'anna' }));
    expect(card()).not.toContain(en.away.kept);

    await comeBack(anna);
    await answer('GET', '/api/quizzes', quizzes);

    expect(hidden('h2')).toBe(false);
    expect(card()).toBeUndefined();
  });

  it.each([
    ['logged out', null, en.account.loggedOut],
    ['lapsed', lapsed, en.account.lapsed],
  ])('hides them when the user has %s, and offers a new tab', async (_, account, text) => {
    await openList();

    await comeBack(account);

    expect(hidden('h2')).toBe(true);
    expect(card()).toContain(text);
    expect(loginLinks()[0].getAttribute('target')).toBe('_blank');
  });

  it('keeps a typed title for the owner, and says so', async () => {
    await openList();
    await type('#new-title', 'Fiskar');

    await comeBack(bo);
    expect(card()).toContain(en.away.kept);
    await comeBack(anna);
    await answer('GET', '/api/quizzes', quizzes);

    expect(page.querySelector<HTMLInputElement>('#new-title')!.value).toBe('Fiskar');
  });

  it('keeps what is written in a quiz, also past a refusal for another user', async () => {
    signedIn(anna);
    await open('/quizzes/q1');
    await answer('GET', '/api/question-types', { questionTypes: [] });
    await answer('GET', '/api/quizzes/q1', quiz);
    await press(en.quizzes.rename);
    await type('#quiz-title', 'Fiskar');

    // A second window: the save is pressed before this one has heard of the other user.
    await press(en.quizzes.save);
    await answer('PATCH', '/api/quizzes/q1?version=1', { code: 'quiz_not_found' }, 404);
    await comeBack(bo);

    expect(hidden('h1.verbatim')).toBe(true);
    expect(card()).toContain(en.away.otherUser);
    expect(card()).toContain(en.away.kept);

    await comeBack(anna);

    expect(card()).toBeUndefined();
    expect(page.textContent).not.toContain(en.errors.quiz_not_found);
    expect(page.querySelector<HTMLInputElement>('#quiz-title')!.value).toBe('Fiskar');
    expect(buttons()).toContain(editorTexts.editor.start);
  });

  it('keeps a typed title when the list is then refused for want of a login', async () => {
    await openList();
    await type('#new-title', 'Fiskar');
    await press(en.quizzes.create);
    await answer('POST', '/api/quizzes', { code: 'database_unavailable' }, 503);
    await answer('GET', '/api/quizzes', { code: 'login_required' }, 401);

    expect(page.querySelector<HTMLInputElement>('#new-title')!.value).toBe('Fiskar');
    expect(alerts()).toContain(en.errors.login_required);
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt('/login/done'));
    expect(loginLinks()[0].getAttribute('target')).toBe('_blank');
  });

  it('stays when it cannot be told who is logged in', async () => {
    await openList();
    signedIn(undefined);
    window.dispatchEvent(new Event('focus'));
    await render();

    await answer('GET', '/api/account', { code: 'database_unavailable' }, 503);

    expect(hidden('h2')).toBe(false);
    expect(card()).toBeUndefined();
  });

  it('looks again when the tab becomes visible, as when a phone wakes up', async () => {
    await openList();
    signedIn(bo);

    document.dispatchEvent(new Event('visibilitychange'));
    await render();

    expect(hidden('h2')).toBe(true);
  });

  const lateOwner = async (url: string) => {
    signedIn(undefined);
    await open(url);
    await answer('GET', '/api/account', { code: 'database_unavailable' }, 503);
  };

  it('fetches the list again when the owner was not known as it came', async () => {
    await lateOwner('/quizzes');
    await answer('GET', '/api/quizzes', quizzes);
    await press(filled(en.quizzes.deleteNamed, { title: 'Djur' }));

    await comeBack(bo);

    // Gone before the answer: it may not be bo's.
    expect(page.textContent).not.toContain('Djur');
    await answer('GET', '/api/quizzes', { quizzes: [] });
    expect(page.textContent).not.toContain('Djur');
    expect(card()).toBeUndefined();
  });

  it('fetches the quiz again when the owner was not known as it came', async () => {
    await lateOwner('/quizzes/q1');
    await answer('GET', '/api/question-types', { questionTypes: [] });
    await answer('GET', '/api/quizzes/q1', quiz);
    await press(en.quizzes.rename);
    await type('#quiz-title', 'Fiskar');

    await comeBack(bo);

    expect(page.querySelector('h1.verbatim')!.textContent).not.toContain('Djur');
    await answer('GET', '/api/quizzes/q1', { code: 'quiz_not_found' }, 404);
    expect(page.querySelector('#quiz-title')).toBeNull();
    expect(alerts()).toContain(en.errors.quiz_not_found);
  });

  it('keeps a rename typed in the list past a refusal for another user', async () => {
    await openList();
    await press(filled(en.quizzes.renameNamed, { title: 'Djur' }));
    await type('#title-q1', 'Fiskar');
    await press(en.quizzes.save);
    await answer('PATCH', '/api/quizzes/q1?version=1', { code: 'quiz_not_found' }, 404);
    await answer('GET', '/api/quizzes', { quizzes: [] }).catch(() => undefined);

    await comeBack(bo);
    expect(card()).toContain(en.away.kept);
    await comeBack(anna);
    await answer('GET', '/api/quizzes', quizzes);

    expect(page.querySelector<HTMLInputElement>('#title-q1')!.value).toBe('Fiskar');
    expect(page.textContent).not.toContain(en.errors.quiz_not_found);
  });

  describe('and a rename typed before the owner was known', () => {
    const others = { quizzes: [{ ...quizzes.quizzes[0], id: 'q2', title: 'Bos quiz' }] };
    const renaming = async () => {
      await lateOwner('/quizzes');
      await answer('GET', '/api/quizzes', quizzes);
      await press(filled(en.quizzes.renameNamed, { title: 'Djur' }));
      await type('#title-q1', 'Fiskar');
    };
    /** Neither the title nor what was typed, in a text or in a field. */
    const nothingOfAnna = () => {
      expect(page.textContent).not.toContain('Djur');
      expect(page.textContent).not.toContain('Fiskar');
      expect([...page.querySelectorAll('input')].map((input) => input.value)).not.toContain(
        'Fiskar',
      );
    };

    it('shows another user nothing of it', async () => {
      await renaming();

      await comeBack(bo);
      nothingOfAnna();
      await answer('GET', '/api/quizzes', others);

      expect(page.textContent).toContain('Bos quiz');
      expect(page.textContent).not.toContain(en.quizzes.notListed);
      nothingOfAnna();
    });

    it('keeps it when the new list has the quiz', async () => {
      await renaming();

      await comeBack(anna);
      await answer('GET', '/api/quizzes', quizzes);

      expect(page.querySelector<HTMLInputElement>('#title-q1')!.value).toBe('Fiskar');
    });

    it('does not bring it back to another user after a refusal closed it', async () => {
      await renaming();
      await press(en.quizzes.save);
      await answer('PATCH', '/api/quizzes/q1?version=1', { code: 'quiz_not_found' }, 404);
      await comeBack(bo);
      await answer('GET', '/api/quizzes', others);

      // Bo is taken to be the owner: leaving and coming back restores what was interrupted.
      await comeBack(anna);
      await comeBack(bo);
      await answer('GET', '/api/quizzes', others);

      nothingOfAnna();
    });

    it('says no more what a quiz was renamed to', async () => {
      await renaming();
      await press(en.quizzes.save);
      await answer('PATCH', '/api/quizzes/q1?version=1', {
        ...quiz,
        title: 'Fiskar',
        version: 2,
      });
      expect(page.textContent).toContain(filled(en.quizzes.renamed, { title: 'Fiskar' }));

      await comeBack(bo);
      await answer('GET', '/api/quizzes', others);

      nothingOfAnna();
    });
  });
});

describe('A refused logout', () => {
  const refuseAfter = async (before: object, then: object | null) => {
    localStorage.setItem(HOST_TOKEN, 'host');
    await startPage(before);
    await press(en.account.logOut);
    // What another tab has done meanwhile.
    signedIn(then);
    await answer('POST', '/api/logout', { code: 'login_unavailable' }, 503);
  };

  it('gives the games back to the same user', async () => {
    await refuseAfter(anna, anna);

    expect(localStorage.getItem(HOST_TOKEN)).toBe('host');
  });

  it.each([
    ['another user', { username: 'bo' }],
    ['nobody', null],
  ])('does not give them to %s who is there by then', async (_, then) => {
    await refuseAfter(anna, then);

    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
  });
});

describe('A refused logout, when it cannot then be told who is here', () => {
  it('leaves the games forgotten', async () => {
    localStorage.setItem(HOST_TOKEN, 'host');
    await startPage(anna);
    await press(en.account.logOut);
    signedIn(undefined);
    await answer('POST', '/api/logout', { code: 'login_unavailable' }, 503);
    const asked = request('GET', '/api/account');
    // The page asks once more when this fails, and hears then who is here.
    signedIn(anna);

    asked.flush({ code: 'database_unavailable' }, { status: 503, statusText: '503' });
    await render();

    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
  });
});

describe('The id of a join', () => {
  const lost = async (name = 'Åsa') => {
    await type('#nickname', name);
    await submit();
    const sent = request('POST', JOIN);
    sent.error(new ProgressEvent('error'));
    await render();
    return sent.request.body.joinId as string;
  };
  const reload = async (url = `/play/${PIN}`) => {
    TestBed.resetTestingModule();
    page.remove();
    await open(url);
  };
  const next = async () => {
    await submit();
    return request('POST', JOIN).request.body.joinId as string;
  };

  it('is the same after a reload', async () => {
    await open(`/play/${PIN}`);
    const first = await lost();

    await reload();

    expect(await next()).toBe(first);
  });

  it('is new for another nickname', async () => {
    await open(`/play/${PIN}`);
    const first = await lost();

    await type('#nickname', 'Bo');

    expect(await next()).not.toBe(first);
  });

  it('is new after the player was removed', async () => {
    await open(`/play/${PIN}`);
    await type('#nickname', 'Åsa');
    await submit();
    const removed = request('POST', JOIN);
    removed.flush({ code: 'player_removed' }, { status: 409, statusText: 'Conflict' });
    await render();

    expect(await next()).not.toBe(removed.request.body.joinId);
  });

  it('is new for another game', async () => {
    await open(`/play/${PIN}`);
    const first = await lost();

    await reload('/play/111111');
    await type('#nickname', 'Åsa');
    await submit();

    const sent = request('POST', '/api/games/111111/players');
    expect(sent.request.body.joinId).not.toBe(first);
  });

  it('is not used again after a logout in another tab, not even after a reload', async () => {
    await open(`/play/${PIN}`);
    const first = await lost();
    const kept = sessionStorage.getItem('sunquizzed.joinDraft')!;
    TestBed.resetTestingModule();
    page.remove();
    await startPage(anna);
    await press(en.account.logOut);
    await answer('POST', '/api/logout', null, 204);
    // The other tab still has its own.
    sessionStorage.setItem('sunquizzed.joinDraft', kept);

    await reload();

    expect(nickname().value).toBe('');
    await type('#nickname', 'Åsa');
    expect(await next()).not.toBe(first);
  });

  it('leaves a guest’s nickname when another tab stores something else', async () => {
    await startPage(null);
    await go(`/play/${PIN}`);
    await type('#nickname', 'Kim');

    window.dispatchEvent(new StorageEvent('storage', { key: PLAYER_TOKEN, newValue: 'other' }));
    await render();

    expect(nickname().value).toBe('Kim');
  });

  it('is forgotten with the nickname by an open page when another tab logs out', async () => {
    await open(`/play/${PIN}`);
    const first = await lost();

    localStorage.setItem('sunquizzed.loggedOut', 'another tab');
    window.dispatchEvent(new StorageEvent('storage', { key: 'sunquizzed.loggedOut' }));
    await render();

    expect(nickname().value).toBe('');
    expect(alerts()).not.toContain(en.join.again);
    await type('#nickname', 'Åsa');
    expect(await next()).not.toBe(first);
  });
});

describe('A nickname that is remembered', () => {
  const nickname = () => page.querySelector<HTMLInputElement>('#nickname')!;
  const remembered = { username: 'anna', nickname: 'Åsa' };

  async function joinPage(account: object | null | undefined, url = `/play/${PIN}`) {
    signedIn(account);
    await open(url);
  }

  it('is filled in for a logged-in player, who can change it', async () => {
    await joinPage(remembered);
    expect(nickname().value).toBe('Åsa');

    await type('#nickname', 'Anna');
    await submit();

    const sent = request('POST', JOIN);
    expect(sent.request.body).toMatchObject({ nickname: 'Anna', asAccount: true });
    sent.flush({ code: 'nickname_taken' }, { status: 409, statusText: 'Conflict' });
    await render();
  });

  it('stays as shown: the account’s own is not put over it', async () => {
    localStorage.setItem('sunquizzed.nickname', 'Old');
    await joinPage(undefined);
    // Nothing is shown that would have to be changed.
    expect(nickname().value).toBe('');
    await answer('GET', '/api/account', remembered);
    expect(nickname().value).toBe('Åsa');

    signedIn({ username: 'anna', nickname: 'Anki' });
    TestBed.inject(Accounts).refresh();
    await render();
    expect(nickname().value).toBe('Åsa');
  });

  it('is a guest’s own when the server takes too long to say who is here', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.setItem('sunquizzed.nickname', 'Bo');
    await joinPage(undefined);
    await submit();
    expect(http.match(JOIN)).toEqual([]);

    await vi.advanceTimersByTimeAsync(ANSWER_LIMIT);
    await render();

    const sent = request('POST', JOIN);
    expect(sent.request.body).toMatchObject({ nickname: 'Bo' });
    expect(sent.request.body.asAccount).toBeFalsy();
    // Who it was after all changes nothing that is shown.
    await answer('GET', '/api/account', remembered);
    expect(nickname().value).toBe('Bo');
    sent.flush({ code: 'nickname_taken' }, { status: 409, statusText: 'Conflict' });
    await render();
    vi.useRealTimers();
  });

  it.each([
    ['the account’s own', remembered, 'Åsa', true],
    ['a guest’s last', null, 'Bo', false],
  ])('waits for who is here before joining, then with %s', async (_, account, name, asAccount) => {
    localStorage.setItem('sunquizzed.nickname', 'Bo');
    await joinPage(undefined);

    await submit();
    await submit();
    expect(page.textContent).toContain(en.join.joining);
    expect(http.match(JOIN)).toEqual([]);
    await answer('GET', '/api/account', account, account ? 200 : 204);

    const sent = request('POST', JOIN);
    expect(sent.request.body).toMatchObject({ nickname: name });
    expect(!!sent.request.body.asAccount).toBe(asAccount);
    sent.flush({ code: 'nickname_taken' }, { status: 409, statusText: 'Conflict' });
    await render();
  });

  it('joins as a guest when it cannot be told who is here', async () => {
    await joinPage(undefined);
    await type('#nickname', 'Bo');
    await submit();

    await loseConnection('GET', '/api/account');

    const sent = request('POST', JOIN);
    expect(sent.request.body).toMatchObject({ nickname: 'Bo' });
    expect(sent.request.body.asAccount).toBeFalsy();
    sent.flush({ code: 'nickname_taken' }, { status: 409, statusText: 'Conflict' });
    await render();
  });

  it('is asked for when there is none to fill in after all', async () => {
    await joinPage(undefined);
    await submit();

    await answer('GET', '/api/account', null, 204);

    expect(alerts()).toContain(en.join.nicknameMissing);
    expect(document.activeElement).toBe(nickname());
  });

  it('is not sent for a login that turns out to have ended: the player chooses', async () => {
    await joinPage(undefined);
    await type('#nickname', 'Bo');
    await submit();

    await answer('GET', '/api/account', lapsed);

    expect(buttons()).toContain(en.join.asGuest);
    expect(http.match(JOIN)).toEqual([]);
  });

  it('is not filled in over one that was typed and erased', async () => {
    localStorage.setItem('sunquizzed.nickname', 'Old');
    await joinPage(undefined);
    await type('#nickname', 'B');
    await type('#nickname', '');

    await answer('GET', '/api/account', remembered);

    expect(nickname().value).toBe('');
  });

  it('joins as the user that the app knows of, however slow the server is to say it again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await startPage(remembered);
    signedIn(undefined);
    await go(`/play/${PIN}`);
    await type('#nickname', 'Bo');
    await vi.advanceTimersByTimeAsync(ANSWER_LIMIT);
    await render();

    await submit();

    const sent = request('POST', JOIN);
    expect(sent.request.body).toMatchObject({ nickname: 'Bo', asAccount: true });
    sent.flush({ code: 'nickname_taken' }, { status: 409, statusText: 'Conflict' });
    await answer('GET', '/api/account', remembered);
    vi.useRealTimers();
  });

  it('never comes over what the player has typed', async () => {
    await joinPage(undefined);
    await type('#nickname', 'Bo');
    await answer('GET', '/api/account', remembered);

    expect(nickname().value).toBe('Bo');
  });

  it('is kept for a guest’s next game, until a logout', async () => {
    useFakeSockets();
    await joinPage(null);
    await type('#nickname', ' Bo ');
    await submit();
    await answer('POST', JOIN, { token: 'secret' }, 201);

    await go('/play');
    expect(nickname().value).toBe('Bo');

    signedIn(anna);
    await go('/');
    await press(en.account.logOut);
    await answer('POST', '/api/logout', null, 204);
    signedIn(null);
    await go('/play');

    expect(nickname().value).toBe('');
  });

  it('is not filled in for a guest after a logout that this page had not heard of', async () => {
    await startPage(remembered);
    // Another tab logs out, and the answer to the next question is slow.
    localStorage.setItem('sunquizzed.loggedOut', 'another tab');
    signedIn(undefined);
    await go(`/play/${PIN}`);

    expect(nickname().value).toBe('');
    await answer('GET', '/api/account', null, 204);
    expect(nickname().value).toBe('');
  });

  it('gives way to the account’s own after a login from a prefilled form', async () => {
    localStorage.setItem('sunquizzed.nickname', 'Old');
    await joinPage(null);
    expect(nickname().value).toBe('Old');
    const login = page.querySelector<HTMLAnchorElement>('a[href^="/api/login"]')!;
    login.addEventListener('click', (event) => event.preventDefault());

    login.click();

    expect(JSON.parse(sessionStorage.getItem('sunquizzed.joinDraft')!).nickname).toBe('');
  });
});

describe('A running game on the start page', () => {
  const hosted = { pin: PIN, role: 'host', token: 'mine', quizTitle: 'Djur' };
  const played = { pin: '222222', role: 'player', token: 'theirs', quizTitle: 'Städer' };
  const lead = () => page.querySelector('.lead')!;
  const toGame = () => page.querySelector<HTMLAnchorElement>('.lead a')!;

  it('takes the place of the headline, and leads to the game as its host', async () => {
    running([hosted]);
    await startPage(anna);

    expect(lead().textContent).toContain(lazy.myGames.back);
    expect(lead().textContent).toContain('Djur');
    expect(lead().textContent).toContain(filled(lazy.myGames.host, { pin: '482 913' }));
    expect(lead().querySelector('h1')!.parentElement!.classList).toContain('unseen');
    expect(toGame().getAttribute('href')).toBe(`/host/${PIN}`);
    // Only once it is chosen: nothing is kept for a game that is only listed.
    expect(localStorage.getItem(`sunquizzed.token.host.${PIN}`)).toBeNull();

    useFakeSockets();
    toGame().click();
    await render();

    expect(localStorage.getItem(`sunquizzed.token.host.${PIN}`)).toBe('mine');
  });

  it('is one game when the account both hosts and plays in it, with a way to each', async () => {
    running([hosted, { ...played, pin: PIN, quizTitle: 'Djur' }]);
    await startPage(anna);

    expect(lead().textContent).toContain(lazy.myGames.back);
    expect(lead().textContent).toContain(filled(lazy.myGames.both, { pin: '482 913' }));
    expect(lead().textContent).not.toContain(filled(lazy.myGames.several, { count: 2 }));
    await press(lead().querySelector('button')!.textContent!.trim());

    expect(page.querySelector('dialog h2')!.textContent).toContain(lazy.myGames.chooseRole);
    const listed = [...page.querySelectorAll<HTMLAnchorElement>('dialog a')];
    expect(listed.map((each) => each.getAttribute('href'))).toEqual([
      `/host/${PIN}`,
      `/play/${PIN}`,
    ]);
    expect(listed[0].textContent).toContain(filled(lazy.myGames.host, { pin: '482 913' }));
    expect(listed[1].textContent).toContain(filled(lazy.myGames.player, { pin: '482 913' }));
  });

  it('counts games, not the ways to them', async () => {
    running([hosted, { ...played, pin: PIN }, played]);
    await startPage(anna);

    await press(filled(lazy.myGames.several, { count: 2 }));

    expect(page.querySelector('dialog h2')!.textContent).toContain(lazy.myGames.choose);
    expect(page.querySelectorAll('dialog a')).toHaveLength(3);
  });

  it('is one of a list when there are several', async () => {
    running([hosted, played]);
    await startPage(anna);

    await press(filled(lazy.myGames.several, { count: 2 }));

    const listed = [...page.querySelectorAll<HTMLAnchorElement>('dialog a')];
    expect(listed.map((each) => each.getAttribute('href'))).toEqual([
      `/host/${PIN}`,
      '/play/222222',
    ]);
  });

  it('is not asked for by a guest, and gone after a logout', async () => {
    running([hosted]);
    await startPage(null);
    expect(toGame()).toBeNull();
    await close();
    running([hosted]);
    await startPage(anna);

    await press(en.account.logOut);
    await answer('POST', '/api/logout', null, 204);

    expect(toGame()).toBeNull();
  });

  const comeBack = async (account: object | null) => {
    signedIn(account);
    window.dispatchEvent(new Event('focus'));
    await render();
  };

  it.each([
    ['the login ends', lapsed],
    ['someone else is here', { username: 'bo' }],
  ])('closes the list of several when %s', async (_, account) => {
    running([hosted, played]);
    await startPage(anna);
    await press(filled(lazy.myGames.several, { count: 2 }));
    running(undefined);

    await comeBack(account);

    expect(page.querySelector('dialog')).toBeNull();
    for (const asked of http.match('/api/games')) {
      asked.flush({ games: [] });
    }
  });

  it('is not shown to the next user while theirs is asked for', async () => {
    running([hosted]);
    await startPage(anna);
    running(undefined);

    await comeBack({ username: 'bo' });

    expect(toGame()).toBeNull();
    await answer('GET', '/api/games', { games: [] });
  });

  it('is not shown when there was a logout while it was asked for', async () => {
    running(undefined);
    await startPage(anna);
    localStorage.setItem('sunquizzed.loggedOut', 'another tab');

    await answer('GET', '/api/games', { games: [hosted] });

    expect(toGame()).toBeNull();
  });

  it('gives no token to a browser that was logged out while it was asked for', async () => {
    running(undefined);
    signedIn(anna);
    await open('/quizzes');
    await answer('GET', '/api/quizzes', { quizzes: [] });
    localStorage.setItem('sunquizzed.loggedOut', 'another tab');

    await answer('GET', '/api/games', { games: [hosted] });

    expect(localStorage.getItem(`sunquizzed.token.host.${PIN}`)).toBeNull();
  });

  it('is listed once on the quizzes when this browser knew of it too', async () => {
    useFakeSockets();
    localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'mine');
    running([hosted]);
    signedIn(anna);
    await open('/quizzes');
    await answer('GET', '/api/quizzes', { quizzes: [] });
    await accept();
    await send({ role: 'host', quizTitle: 'Djur' });

    const bar = [...page.querySelectorAll(`a[href="/host/${PIN}"]`)];
    expect(bar).toHaveLength(1);
  });

  it('says when it cannot be told, and asks again', async () => {
    running(undefined);
    await startPage(anna);
    await loseConnection('GET', '/api/games');
    expect(page.textContent).toContain(en.errors.noAnswer);

    await press(en.errors.retry);
    await answer('GET', '/api/games', { games: [hosted] });

    expect(toGame()).not.toBeNull();
    expect(page.textContent).not.toContain(en.errors.noAnswer);
  });

  it('is shown to its host on the quizzes of another computer', async () => {
    running([hosted, played]);
    signedIn(anna);
    await open('/quizzes');
    await answer('GET', '/api/quizzes', { quizzes: [] });

    const bar = [...page.querySelectorAll('a')].map((each) => each.getAttribute('href'));
    expect(bar).toContain(`/host/${PIN}`);
    expect(bar).not.toContain('/play/222222');
  });

  it('opens at its address for the host who logged in elsewhere', async () => {
    useFakeSockets();
    running([hosted]);
    signedIn(anna);

    await open(`/host/${PIN}`);

    expect(localStorage.getItem(`sunquizzed.token.host.${PIN}`)).toBe('mine');
    expect(page.textContent).toContain(hostTexts.host.connecting.title);
  });

  it('says only that it could not ask, when it could not', async () => {
    running(undefined);
    signedIn(anna);
    await open(`/host/${PIN}`);

    await loseConnection('GET', '/api/games');

    expect(page.textContent).toContain(en.errors.noAnswer);
    expect(page.textContent).not.toContain(hostTexts.host.notHost.title);
  });

  it('offers a guest at the host’s address to log in', async () => {
    signedIn(null);
    await open(`/host/${PIN}`);

    expect(page.textContent).toContain(lazy.myGames.loginToContinue);
    expect(loginLinks()[0].getAttribute('href')).toBe(loginAt(`/host/${PIN}`));
  });
});
