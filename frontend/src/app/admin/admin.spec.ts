import { vi } from 'vitest';
import en from '../../../public/i18n/en.json';
import editorTexts from '../quizzes/texts.en.json';
import { SETTLE } from '../game/settle';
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
  signedIn,
  type,
} from '../testing/harness';
import { socket, useFakeSockets } from '../testing/live-server';
import linkFile from '../invite/link-texts.en.json';
import texts from './texts.en.json';

const t = texts.admin;
const linkTexts = linkFile.inviteLink;
const quizTexts = en.quizzes;
const quizFiles = editorTexts.files;
const quizTypes = editorTexts.types;

const text = () => page.textContent!.replace(/\s+/g, ' ');
const alerts = () =>
  [...page.querySelectorAll('[role=alert]')]
    .map((each) => each.textContent!.replace(/\s+/g, ' ').trim())
    .join(' ');
const row = (id: string) => page.querySelector<HTMLElement>(`[data-user="${id}"]`)!;
const ids = () =>
  [...page.querySelectorAll<HTMLElement>('[data-user]')].map((each) => each.dataset['user']);
const invite = (id: string) => page.querySelector<HTMLElement>(`[data-invite="${id}"]`)!;
const inviteIds = () =>
  [...page.querySelectorAll<HTMLElement>('[data-invite]')].map((each) => each.dataset['invite']);
const approve = (name: string) => filled(t.requests.approveNamed, { name });
const refuse = (name: string) => filled(t.requests.refuseNamed, { name });
const newLink = (name: string) => filled(t.invites.newLinkNamed, { name });
const cancelInvite = (name: string) => filled(t.invites.removeNamed, { name });
const manage = (name: string) => filled(t.users.manageNamed, { name });

const overview = (more: object = {}) => ({
  registration: 'approval',
  online: true,
  requests: 2,
  used: 1,
  max: 2,
  ...more,
});
const user = (id: string, username: string | undefined, more: object = {}) => ({
  id,
  username,
  registeredAt: username && '2026-12-30T05:17:04Z',
  account: true,
  quizzes: 0,
  files: 0,
  bytes: 0,
  ...more,
});
const USERS = [
  user('1', 'kim', { account: false }),
  user('2', 'lo'),
  user('3', 'anna', { email: 'Anna@Example.com', quizzes: 1, files: 1, bytes: 312000 }),
];
const WHEN = '2026-12-30T06:02:09Z';
const LATER = '2027-01-13T06:02:09Z';
const INVITES = [
  { id: 'r1', email: 'anna@example.com', requestedAt: WHEN },
  { id: 'r2', email: 'bo@example.com', requestedAt: WHEN },
  { id: 'i1', email: 'cleo@example.com', requestedAt: WHEN, expiresAt: LATER },
  { id: 'i2', expiresAt: LATER },
];
const TOKEN = 'Jx3q9Vb1kR7mT5nW2sYc8hLdP4fGzA6uE0oIiQvXtKj';
const detail = (more: object = {}) => ({
  ...USERS[2],
  locked: false,
  quizzes: [
    { id: 'q', title: 'Capitals of the north', questions: 4, updatedAt: '2026-12-29T10:00:00Z' },
  ],
  files: [{ file: 'f.jpg', name: 'beach.jpg', bytes: 312000, inUse: false, quizzes: [] }],
  ...more,
});

const refused = (method: string, url: string, status: number, code: string) =>
  answer(method, url, { code }, status);
const overviewAnswer = (more?: object) => answer('GET', '/api/admin/overview', overview(more));

const typesAnswer = (questionTypes: object[] = []) =>
  answer('GET', '/api/admin/question-types', { questionTypes });

const listsAnswer = async (users: object[] = USERS, invites: object[] = INVITES) => {
  await answer('GET', '/api/admin/invites', { invites });
  await answer('GET', '/api/admin/users', { users });
};

async function loggedIn(users: object[] = USERS, types: object[] = [], overviewMore?: object) {
  await open('/admin');
  await overviewAnswer(overviewMore);
  await listsAnswer(users);
  await typesAnswer(types);
}

async function managing(name = 'anna', body: object = detail()) {
  await loggedIn();
  await press(manage(name));
  await answer('GET', '/api/admin/users/3', body);
}

// jsdom has no modal dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(close);

describe('The administrator’s login', () => {
  const loginForm = () => page.querySelector('#admin-password');

  async function tried() {
    await open('/admin');
    await refused('GET', '/api/admin/overview', 401, 'admin_login_required');
    await type('#admin-username', 'root');
    await type('#admin-password', 'a long password');
    await press(t.login.submit);
  }

  it('logs in and shows how things are', async () => {
    await tried();
    expect(request('POST', '/api/admin/login').request.body).toEqual({
      username: 'root',
      password: 'a long password',
    });
  });

  it('shows the page once the server says who is here', async () => {
    await open('/admin');
    await refused('GET', '/api/admin/overview', 401, 'admin_login_required');
    expect(text()).not.toContain(t.login.ended);
    await type('#admin-username', 'root');
    await type('#admin-password', 'a long password');
    await press(t.login.submit);
    await answer('POST', '/api/admin/login', null, 204);

    await overviewAnswer();
    await listsAnswer();
    await typesAnswer();

    expect(loginForm()).toBeNull();
    expect(text()).toContain(filled(t.requestCount, { count: 2 }));
    expect(ids()).toEqual(['1', '2', '3']);
  });

  it.each([
    [403, 'wrong_password', t.errors.wrongPassword],
    [429, 'too_many_attempts', t.errors.tooManyAttempts],
  ])('says why it did not work: %i %s', async (status, code, message) => {
    await tried();

    await refused('POST', '/api/admin/login', status, code);

    expect(alerts()).toContain(message);
    expect(loginForm()).not.toBeNull();
  });

  it('gets the proof anew when the server did not take it', async () => {
    await tried();

    await refused('POST', '/api/admin/login', 403, 'csrf_failed');
    await refused('GET', '/api/admin/overview', 401, 'admin_login_required');

    expect(alerts()).toContain(en.errors.csrf_failed);
  });

  it('gives the button back when the browser does not keep the login', async () => {
    await tried();

    await answer('POST', '/api/admin/login', null, 204);
    await refused('GET', '/api/admin/overview', 401, 'admin_login_required');

    expect(button(t.login.submit).getAttribute('aria-disabled')).toBe('false');
    expect(alerts()).toContain(en.errors.csrf_failed);
  });

  it('asks for both before it sends anything', async () => {
    await open('/admin');
    await refused('GET', '/api/admin/overview', 401, 'admin_login_required');

    await press(t.login.submit);

    expect(alerts()).toContain(t.login.missing);
  });

  it('says when there is no administrator', async () => {
    await open('/admin');

    await refused('GET', '/api/admin/overview', 404, 'not_found');

    expect(text()).toContain(t.none);
    expect(loginForm()).toBeNull();
  });

  it('offers to try again when the server does not answer', async () => {
    await open('/admin');
    await loseConnection('GET', '/api/admin/overview');
    expect(alerts()).toContain(en.errors.noAnswer);

    await press(en.errors.retry);
    await refused('GET', '/api/admin/overview', 401, 'admin_login_required');

    expect(loginForm()).not.toBeNull();
  });

  it('logs out, and forgets what was shown', async () => {
    await loggedIn();

    await press(t.logOut);
    await answer('POST', '/api/admin/logout', null, 204);

    expect(loginForm()).not.toBeNull();
    expect(text()).toContain(t.loggedOut);
    expect(text()).not.toContain('anna');
  });

  it('says that it logged out when only the answer was lost', async () => {
    await loggedIn();

    await press(t.logOut);
    await loseConnection('POST', '/api/admin/logout');
    await refused('GET', '/api/admin/overview', 401, 'admin_login_required');

    expect(loginForm()).not.toBeNull();
    expect(text()).toContain(t.loggedOut);
    expect(text()).not.toContain(t.errors.logOut);
  });

  it('says that the login remains when the server says so after a lost answer', async () => {
    await loggedIn();

    await press(t.logOut);
    await loseConnection('POST', '/api/admin/logout');
    expect(text()).not.toContain(t.errors.logOut);
    await overviewAnswer();

    expect(alerts()).toContain(t.errors.logOut);
  });

  it('does not say either when the server cannot be asked after a lost answer', async () => {
    await loggedIn();

    await press(t.logOut);
    await loseConnection('POST', '/api/admin/logout');
    await loseConnection('GET', '/api/admin/overview');

    expect(alerts()).toContain(t.errors.unknownOutcome);
    expect(alerts()).not.toContain(t.errors.logOut);
  });

  it('says that the login has ended, and leaves the user’s own login alone', async () => {
    signedIn({ username: 'anna' });
    await loggedIn();

    await press(approve('bo@example.com'));
    await refused('POST', '/api/admin/invites/r2/link', 401, 'admin_login_required');

    expect(text()).toContain(t.login.ended);
    expect(invite('r2')).toBeNull();
    // Nothing asks about the user's account.
    expect(http.match('/api/account')).toEqual([]);
  });
});

describe('Links to YouTube', () => {
  const state = (more: object = {}) => ({ on: false, version: '2026.12.25', ...more });
  const toggle = () => page.querySelector<HTMLInputElement>('app-admin-metube [role=switch]')!;

  it('are not mentioned without a MeTube', async () => {
    await loggedIn();

    expect(page.querySelector('app-admin-metube')).toBeNull();
    expect(text()).not.toContain('YouTube');
  });

  it('are turned on, with the version of MeTube shown', async () => {
    await loggedIn(USERS, [], { metube: true });
    await answer('GET', '/api/admin/metube', state());
    expect(text()).toContain(filled(t.metube.version, { version: '2026.12.25' }));
    expect(toggle().checked).toBe(false);

    toggle().click();
    await render();
    const put = request('PUT', '/api/admin/metube');
    expect(put.request.body).toEqual({ on: true });
    // It moves when the server has said so.
    expect(toggle().checked).toBe(false);
    put.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    await answer('GET', '/api/admin/metube', state({ on: true }));
    expect(toggle().checked).toBe(true);
    expect(text()).toContain(t.metube.savedOn);
  });

  it('say when MeTube does not answer, and when it keeps its files', async () => {
    await loggedIn(USERS, [], { metube: true });
    await answer('GET', '/api/admin/metube', { on: true, keepsFiles: true });

    expect(text()).toContain(t.metube.silent);
    expect(text()).toContain('DELETE_FILE_ON_TRASHCAN=ask');
  });

  it('are not said to be broken when the login has ended', async () => {
    await loggedIn(USERS, [], { metube: true });
    await refused('GET', '/api/admin/metube', 401, 'admin_login_required');

    expect(text()).toContain(t.login.ended);
    expect(text()).not.toContain(en.errors.unexpected);
  });

  it('can be asked for again when the connection is gone', async () => {
    await loggedIn(USERS, [], { metube: true });
    await loseConnection('GET', '/api/admin/metube');
    expect(toggle()).toBeNull();

    page.querySelector<HTMLButtonElement>('app-admin-metube button')!.click();
    await render();
    await answer('GET', '/api/admin/metube', state());
    expect(toggle()).not.toBeNull();
  });
});

describe('Who may register', () => {
  const radio = (mode: string) => page.querySelector<HTMLInputElement>(`input[value=${mode}]`)!;

  it('says what each mode means, and which applies', async () => {
    await loggedIn();

    for (const help of [t.mode.openHelp, t.mode.approvalHelp, t.mode.closedHelp, t.mode.online]) {
      expect(text()).toContain(help);
    }
    expect(radio('approval').checked).toBe(true);
    expect(button(t.mode.save).getAttribute('aria-disabled')).toBe('true');
  });

  it('changes the mode only when told to save', async () => {
    await loggedIn();

    radio('closed').click();
    await render();
    await press(t.mode.save);
    const sent = request('PUT', '/api/admin/registration');
    expect(sent.request.body).toEqual({ mode: 'closed' });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await overviewAnswer({ registration: 'closed' });

    expect(text()).toContain(t.mode.savedClosed);
    expect(radio('closed').checked).toBe(true);
  });

  it('shows requests and invites while the login service does not answer', async () => {
    await open('/admin');
    await overviewAnswer();
    await answer('GET', '/api/admin/invites', { invites: INVITES });
    await refused('GET', '/api/admin/users', 503, 'login_unavailable');
    await typesAnswer();

    expect(inviteIds()).toEqual(['r1', 'r2', 'i1', 'i2']);
    expect(text()).toContain(filled(t.requestCount, { count: 2 }));
    expect(alerts()).toContain(en.errors.login_unavailable);
  });

  it('keeps what it showed when it cannot be asked anew, and asks again when back online', async () => {
    await loggedIn();

    window.dispatchEvent(new Event('focus'));
    await loseConnection('GET', '/api/admin/overview');

    expect(alerts()).toContain(t.stale);
    expect(text()).toContain('anna');
    window.dispatchEvent(new Event('online'));
    await overviewAnswer();
    expect(text()).not.toContain(t.stale);
  });
});

// jsdom counts no clicks by itself.
const tap = (name: string) =>
  button(name).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
const escapeFrom = (dialog: Element) => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  dialog.querySelector('button')!.dispatchEvent(event);
  return event.defaultPrevented;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, SETTLE + 20));
const link = () => page.querySelector('dialog .link')!.textContent!.trim();
const linkAnswer = (id: string) =>
  answer('POST', `/api/admin/invites/${id}/link`, { id, token: TOKEN, expiresAt: LATER });
const tick = async (id: string) => {
  invite(id).querySelector<HTMLInputElement>('input')!.click();
  await render();
};

describe('Requests for an invite', () => {
  const warned = (id: string) => !invite(id).querySelector('.known')!.classList.contains('unseen');

  it('are listed, and say if a user has the address, however it is written', async () => {
    await loggedIn();

    expect(invite('r1').textContent).toContain('anna@example.com');
    expect(warned('r1')).toBe(true);
    expect(warned('r2')).toBe(false);
    expect(invite('i2').textContent).toContain(t.invites.noAddress);
  });

  it('are approved, which shows the link once, and keeps the row in its place', async () => {
    await loggedIn(USERS, [], { publicUrl: 'https://quiz.example.com' });

    await press(approve('bo@example.com'));
    await linkAnswer('r2');
    await overviewAnswer({ requests: 1, publicUrl: 'https://quiz.example.com' });

    expect(link()).toBe(`https://quiz.example.com/invite#${TOKEN}`);
    expect(dialogText()).toContain(linkTexts.warning);
    expect(dialogText()).not.toContain(linkTexts.localOnly);
    await settle();
    await press(linkTexts.done);
    expect(page.querySelector('dialog')).toBeNull();
    expect(text()).not.toContain(TOKEN);
    expect(inviteIds()).toEqual(['r1', 'r2', 'i1', 'i2']);
    expect(invite('r2').textContent).toContain(t.invites.newLink);
    expect(invite('r2').querySelector('input')!.disabled).toBe(true);
    expect(document.activeElement).toBe(invite('r2').querySelector('.status'));
  });

  it('say when the link works only on this computer, and copy it when asked', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      await loggedIn();

      await press(approve('bo@example.com'));
      await linkAnswer('r2');
      await overviewAnswer();
      expect(link()).toBe(`${location.origin}/invite#${TOKEN}`);
      expect(dialogText()).toContain(linkTexts.localOnly);
      await press(linkTexts.copy);

      expect(writeText).toHaveBeenCalledWith(`${location.origin}/invite#${TOKEN}`);
      expect(dialogText()).toContain(linkTexts.copied);
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it('keep a link that has just arrived from a quick tap and from Escape', async () => {
    await loggedIn();
    await press(approve('bo@example.com'));
    await linkAnswer('r2');
    await overviewAnswer();

    tap(linkTexts.done);
    await render();
    expect(link()).toContain(TOKEN);
    expect(escapeFrom(dialog())).toBe(true);

    await settle();
    await render();
    expect(escapeFrom(dialog())).toBe(false);
    tap(linkTexts.done);
    await render();
    expect(page.querySelector('dialog')).toBeNull();
  });

  it('are refused after a yes', async () => {
    await loggedIn();

    await press(refuse('bo@example.com'));
    await press(t.requests.refuseYes);
    const sent = request('POST', '/api/admin/invites/remove');
    expect(sent.request.body).toEqual({ ids: ['r2'] });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await overviewAnswer({ requests: 1 });

    expect(invite('r2').querySelector('.outcome')!.textContent).toContain(t.requests.refused);
    expect(document.activeElement).toBe(invite('r2').querySelector('.outcome'));
    expect(text()).toContain(filled(t.requests.refusedOne, { name: 'bo@example.com' }));
  });

  it('are refused many at once', async () => {
    await loggedIn();

    await tick('r1');
    await tick('r2');
    await press(t.requests.refuseSelected);
    expect(dialogText()).toContain(filled(t.requests.refuseMany, { count: 2 }));
    await press(t.requests.refuseYes);
    const sent = request('POST', '/api/admin/invites/remove');
    expect(sent.request.body).toEqual({ ids: ['r1', 'r2'] });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await overviewAnswer({ requests: 0 });

    expect(text()).toContain(filled(t.requests.refusedMany, { count: 2 }));
    expect(button(t.requests.refuseSelected).getAttribute('aria-disabled')).toBe('true');
  });

  it('are not refused by the second of two quick taps', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    await loggedIn();
    await press(refuse('bo@example.com'));

    now.mockReturnValue(1000 + SETTLE - 1);
    tap(t.requests.refuseYes);
    await render();
    http.expectNone('/api/admin/invites/remove');

    now.mockReturnValue(1000 + SETTLE);
    tap(t.requests.refuseYes);
    await render();
    await answer('POST', '/api/admin/invites/remove', null, 204);
    await overviewAnswer();
    now.mockRestore();
  });

  it('that are gone meanwhile say so', async () => {
    await loggedIn();

    await press(approve('bo@example.com'));
    await refused('POST', '/api/admin/invites/r2/link', 404, 'invite_not_found');
    await overviewAnswer();

    expect(invite('r2').querySelector('.outcome')!.textContent).toContain(t.invites.gone);
    expect(alerts()).toContain(t.errors.inviteGone);
  });

  it('are asked for anew with the other lists', async () => {
    await loggedIn();

    await press(t.refresh);
    await overviewAnswer({ requests: 0 });
    await listsAnswer([USERS[2]], [INVITES[2]]);
    await typesAnswer();

    expect(inviteIds()).toEqual(['i1']);
    expect(text()).toContain(t.requests.none);
    expect(ids()).toEqual(['3']);
  });
});

describe('A list asked for anew while something is being done', () => {
  it('is asked for again, so that an approved request is not offered again', async () => {
    await loggedIn();
    await press(t.refresh);
    await overviewAnswer();
    const before = request('GET', '/api/admin/invites');

    await press(approve('bo@example.com'));
    await answer('POST', '/api/admin/invites/r2/link', { token: TOKEN, expiresAt: LATER });

    expect(before.cancelled).toBe(true);
    await answer('GET', '/api/admin/invites', { invites: [] });
    await answer('GET', '/api/admin/users', { users: USERS });
    await typesAnswer();
    await overviewAnswer();
  });

  it('leaves an open question able to say that what it is about is gone', async () => {
    await loggedIn();
    await press(t.refresh);
    await overviewAnswer();
    await press(cancelInvite('cleo@example.com'));

    await answer('GET', '/api/admin/invites', { invites: [] });
    await press(t.invites.removeYes);

    const sent = request('POST', '/api/admin/invites/remove');
    expect(sent.request.body).toEqual({ ids: ['i1'] });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    await answer('GET', '/api/admin/users', { users: USERS });
    await typesAnswer();
    await overviewAnswer();
  });
});

describe('An email address', () => {
  it('can be broken before the @ and the dots, and reads as it is', async () => {
    await loggedIn();

    const address = invite('i1').querySelector('app-address')!;
    expect(address.textContent).toBe('cleo@example.com');
    expect(address.innerHTML.replace(/<!--.*?-->| _ng[\w-]+=""/g, '')).toBe(
      'cleo<wbr>@example<wbr>.com',
    );
  });
});

describe('A list that cannot be asked for anew', () => {
  it('stays, and says so in the bar below, where it moves nothing', async () => {
    await loggedIn();

    await press(t.refresh);
    await overviewAnswer();
    await loseConnection('GET', '/api/admin/invites');
    await answer('GET', '/api/admin/users', { users: USERS });
    await typesAnswer();

    expect(inviteIds()).toEqual(['r1', 'r2', 'i1', 'i2']);
    expect(page.querySelector('app-load-error')).toBeNull();
    expect(alerts()).toContain(t.stale);
    window.dispatchEvent(new Event('online'));
    await answer('GET', '/api/admin/invites', { invites: [] });
    expect(inviteIds()).toEqual([]);
  });
});

describe('Invites', () => {
  const make = async (email?: string) => {
    if (email !== undefined) {
      await type('#invite-email', email);
    }
    await press(t.invites.make);
  };
  const created = { id: 'n', token: TOKEN, expiresAt: LATER };

  it.each([
    ['dan@example.com', { email: 'dan@example.com' }],
    ['', {}],
  ])('are made for the address %j', async (email, body) => {
    await loggedIn();

    await make(email);
    const sent = request('POST', '/api/admin/invites');
    expect(sent.request.body).toEqual(body);
    sent.flush(created, { status: 201, statusText: 'Created' });
    await render();
    await overviewAnswer();

    expect(link()).toContain(`/invite#${TOKEN}`);
    expect(inviteIds().at(-1)).toBe('n');
    expect(invite('n').textContent).toContain(email || t.invites.noAddress);
    expect(page.querySelector<HTMLInputElement>('#invite-email')!.value).toBe('');
  });

  it('are not sent with an address that is none', async () => {
    await loggedIn();

    await make('dan');

    expect(alerts()).toContain(t.invites.emailInvalid);
    http.expectNone('/api/admin/invites');
  });

  it('say when the address has one already', async () => {
    await loggedIn();

    await make('bo@example.com');
    await refused('POST', '/api/admin/invites', 409, 'invite_exists');
    await overviewAnswer();

    expect(alerts()).toContain(t.errors.inviteExists);
  });

  it('say when one may have been made although the answer is lost', async () => {
    await loggedIn();

    await make('dan@example.com');
    await loseConnection('POST', '/api/admin/invites');
    await overviewAnswer();

    expect(alerts()).toContain(t.errors.unknownOutcome);
  });

  it('get a new link after a yes to the old one stopping', async () => {
    await loggedIn();

    await press(newLink('cleo@example.com'));
    expect(dialogText()).toContain(t.invites.linkText);
    await press(t.invites.linkYes);
    await linkAnswer('i1');
    await overviewAnswer();

    expect(link()).toContain(TOKEN);
  });

  it('are cancelled after a yes, and keep their place', async () => {
    await loggedIn();

    await press(cancelInvite(t.invites.noAddressName));
    await press(t.cancel);
    expect(page.querySelector('dialog')).toBeNull();
    await press(cancelInvite(t.invites.noAddressName));
    await press(t.invites.removeYes);
    const sent = request('POST', '/api/admin/invites/remove');
    expect(sent.request.body).toEqual({ ids: ['i2'] });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await overviewAnswer();

    expect(invite('i2').querySelector('.outcome')!.textContent).toContain(t.invites.removed);
    expect(inviteIds()).toEqual(['r1', 'r2', 'i1', 'i2']);
  });
});

describe('Invites of a user', () => {
  const theirs = [{ id: 'u1', from: '3', expiresAt: LATER }];

  it('say which user each comes from, and offer no new link', async () => {
    await open('/admin');
    await overviewAnswer();
    await listsAnswer(USERS, theirs);
    await typesAnswer();

    const name = filled(t.invites.from, { name: 'anna' });
    expect(invite('u1').textContent).toContain(name);
    expect(invite('u1').querySelector('.renew')).toBeNull();

    await press(filled(t.invites.removeFromNamed, { name: 'anna' }));
    expect(dialogText()).toContain(t.invites.removeFromText);
    await press(t.invites.removeYes);
    await answer('POST', '/api/admin/invites/remove', null, 204);
    await overviewAnswer();
    expect(text()).toContain(filled(t.invites.removedFrom, { name: 'anna' }));
  });

  it('are given by number in the dialog of the user', async () => {
    await managing('anna', detail({ invitesLeft: 2 }));
    const field = () => page.querySelector<HTMLInputElement>('#user-invites')!;
    expect(field().value).toBe('2');

    await type('#user-invites', '101');
    await press(t.userInvites.save);
    expect(alerts()).toContain(filled(en.errors.field.out_of_range, { min: 0, max: 100 }));

    await type('#user-invites', '5');
    await press(t.userInvites.save);
    const sent = request('PUT', '/api/admin/users/3/invites');
    expect(sent.request.body).toEqual({ left: 5 });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    expect(dialogText()).toContain(t.userInvites.saved);
  });

  it('cannot be given to one without an account', async () => {
    await loggedIn();
    await press(manage('kim'));
    await answer('GET', '/api/admin/users/1', detail({ account: false, invitesLeft: 0 }));

    expect(page.querySelector('#user-invites')).toBeNull();
  });
});

describe('One user', () => {
  it('shows what is theirs', async () => {
    await managing();

    expect(text()).toContain('Capitals of the north');
    expect(text()).toContain('beach.jpg');
    expect(text()).toContain(t.user.notLocked);
    expect(button(t.user.unlock).getAttribute('aria-disabled')).toBe('true');
  });

  it('says which users have no account, and shows their address', async () => {
    await loggedIn();

    expect(row('1').textContent).toContain(t.users.noAccount);
    expect(row('3').textContent).toContain('Anna@Example.com');
    expect(row('3').textContent).not.toContain(t.users.noAccount);
  });

  it('can delete one without an account', async () => {
    await loggedIn();
    await press(manage('kim'));
    await answer('GET', '/api/admin/users/1', detail({ ...USERS[0], quizzes: [], files: [] }));

    expect(dialogText()).toContain(t.user.noAccountText);
    await press(t.user.delete);
    await press(t.delete.yes);
    await answer('DELETE', '/api/admin/users/1', null, 204);
    await overviewAnswer();

    expect(row('1').querySelector('.outcome')!.textContent).toContain(t.users.deleted);
  });

  it.each(['reset', 'delete'] as const)(
    'does not leave a deletion under way for the question about %s',
    async (step) => {
      await managing();
      await press(filled(quizFiles.deleteNamed, { name: 'beach.jpg' }));
      await press(quizFiles.confirmDelete);

      expect(button(t.user[step]).getAttribute('aria-disabled')).toBe('true');
      await press(t.user[step]);
      await noContent('DELETE', '/api/admin/media/f.jpg');
      await overviewAnswer();

      expect(file('f.jpg').querySelector('.outcome')).not.toBeNull();
      expect(button(t.user.close).getAttribute('aria-disabled')).toBe('false');
    },
  );

  it('unlocks', async () => {
    await managing('anna', detail({ locked: true }));
    expect(text()).toContain(t.user.locked);

    await press(t.user.unlock);
    await answer('POST', '/api/admin/users/3/unlock', null, 204);

    expect(text()).toContain(t.user.notLocked);
    expect(text()).toContain(t.user.unlocked);
  });

  it('asks before a reset, and shows the password once', async () => {
    await managing();

    await press(t.user.reset);
    expect(text()).toContain(t.reset.text);
    await press(t.reset.yes);
    await answer('POST', '/api/admin/users/3/password', { password: 'kalle-anka-42' });

    expect(text()).toContain('kalle-anka-42');
    expect(text()).toContain(t.password.warning);
    await press(t.password.done);
    expect(text()).not.toContain('kalle-anka-42');
  });

  it.each([
    [null, false],
    [{ google: true }, true],
  ])('says before a reset that the link to Google goes, while it is on: %o', async (who, told) => {
    signedIn(who);
    await managing();

    await press(t.user.reset);

    expect(text().includes(t.reset.google)).toBe(told);
  });

  it('keeps no password after the dialog is closed', async () => {
    await managing();
    await press(t.user.reset);
    await press(t.reset.yes);
    await answer('POST', '/api/admin/users/3/password', { password: 'kalle-anka-42' });

    await press(t.user.close);
    await press(manage('anna'));
    await answer('GET', '/api/admin/users/3', detail());

    expect(text()).not.toContain('kalle-anka-42');
  });

  it('says in the dialog that a reset may have happened when the answer is lost', async () => {
    await managing();
    await press(t.user.reset);
    await press(t.reset.yes);

    await loseConnection('POST', '/api/admin/users/3/password');

    const dialog = page.querySelector('dialog')!.textContent!;
    expect(dialog).toContain(en.errors.noAnswer);
    expect(dialog).toContain(t.errors.unknownOutcome);
  });

  it('names what goes with the user, and deletes only after a yes', async () => {
    await managing();

    await press(t.user.delete);
    const asked = page.querySelector('dialog')!.textContent!.replace(/\s+/g, ' ');
    expect(asked).toContain(filled(t.delete.quizzes, { count: 1 }));
    expect(asked).toContain('Capitals of the north');
    expect(asked).toContain('beach.jpg');
    expect(asked).toContain(t.delete.hosted);
    expect(asked).toContain(t.delete.final);
    await press(t.delete.yes);
    await answer('DELETE', '/api/admin/users/3', null, 204);
    await overviewAnswer();

    expect(page.querySelector('dialog')).toBeNull();
    expect(row('3').querySelector('.outcome')!.textContent).toContain(t.users.deleted);
    expect(text()).toContain(filled(t.users.deletedOne, { name: 'anna' }));
  });

  it('counts one already deleted as deleted', async () => {
    await managing();
    await press(t.user.delete);
    await press(t.delete.yes);

    await refused('DELETE', '/api/admin/users/3', 404, 'user_not_found');
    await overviewAnswer();

    expect(row('3').querySelector('.outcome')).not.toBeNull();
  });

  it('only offers to delete one whom the login service no longer has', async () => {
    await loggedIn([user('9', undefined, { quizzes: 2 })]);

    await press(manage(filled(t.users.unknown, { id: '9' })));

    expect(text()).toContain(t.user.gone);
    expect(() => button(t.user.reset)).toThrow();
    await press(t.user.delete);
    expect(text()).toContain(filled(t.delete.quizzes, { count: 2 }));
  });
});

const QUIZ = {
  id: 'q',
  title: 'Capitals of the north',
  version: 3,
  updatedAt: '2026-12-29T10:00:00Z',
  timing: 'speed',
  playback: 'host',
  questions: [
    {
      id: 'q1',
      timeLimitSeconds: 20,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: {
        rows: [
          [
            {
              id: 'a1',
              blocks: [
                { id: 't', block: 'text', text: 'Where is Oslo?' },
                { id: 'm', block: 'media', file: 'map.jpg', width: 4, height: 3 },
              ],
            },
          ],
          [{ id: 'a2', blocks: [{ id: 'a', block: 'text', text: 'Norway' }] }],
        ],
        asks: [{ id: 'k1', do: 'click', pick: 'one', blocks: ['a'], right: ['a'] }],
      },
    },
  ],
};
const questionType = (more: object = {}) => ({
  id: 'mine',
  name: 'Nordic country',
  hidden: false,
  builtIn: false,
  maker: '3',
  design: {
    rows: [
      [
        {
          id: 'a1',
          blocks: [
            { id: 'b1', block: 'text' },
            { id: 'b2', block: 'media' },
          ],
        },
      ],
    ],
    asks: [],
  },
  ...more,
});
const READY = questionType({ id: 'ready', name: 'Ready one', builtIn: true, maker: undefined });

const dialog = () => page.querySelector('dialog')!;
const dialogText = () => dialog().textContent!.replace(/\s+/g, ' ');
const noContent = (method: string, url: string) => answer(method, url, null, 204);
const file = (name: string) => page.querySelector<HTMLElement>(`[data-file="${name}"]`)!;

describe('A user’s quizzes', () => {
  const mine = {
    file: 'f.jpg',
    name: 'beach.jpg',
    bytes: 312000,
    inUse: true,
    quizzes: [{ id: 'q', title: 'Capitals of the north' }],
  };
  const reading = async () => {
    await managing('anna', detail({ files: [mine] }));
    await press(filled(t.quiz.openNamed, { name: 'Capitals of the north' }));
    await answer('GET', '/api/admin/quizzes/q', QUIZ);
  };

  it('can be read, with their files, and nothing in them edited', async () => {
    await reading();

    expect(dialogText()).toContain('Where is Oslo?');
    expect(dialogText()).toContain('Norway');
    expect(dialog().querySelector('img')!.getAttribute('src')).toBe('/media/map.jpg');
    expect(dialog().querySelector('input, textarea, select')).toBeNull();

    await press(t.quiz.back);
    expect(document.activeElement).toBe(
      button(filled(t.quiz.openNamed, { name: 'Capitals of the north' })),
    );
  });

  it('show a question made in the studio with its texts, pictures and right answer', async () => {
    await managing('anna', detail({ files: [mine] }));
    await press(filled(t.quiz.openNamed, { name: 'Capitals of the north' }));
    const design = {
      rows: [
        [{ id: 'a1', blocks: [{ id: 'b1', block: 'text', text: 'Which flag?' }] }],
        [
          {
            id: 'a2',
            blocks: [
              { id: 'b2', block: 'media', file: 'map.jpg', width: 4, height: 3 },
              { id: 'b3', block: 'text', text: 'Sweden' },
            ],
          },
        ],
      ],
      asks: [{ id: 'k1', do: 'click', blocks: ['b2', 'b3'], pick: 'one', right: ['b3'] }],
    };
    const { id, timeLimitSeconds, readingTimeSeconds, maxPoints } = QUIZ.questions[0];
    await answer('GET', '/api/admin/quizzes/q', {
      ...QUIZ,
      questions: [{ id, timeLimitSeconds, readingTimeSeconds, maxPoints, design }],
    });

    expect(dialogText()).toContain('Which flag?');
    expect(dialogText()).toContain('Sweden');
    expect(dialog().querySelector('img')!.getAttribute('src')).toBe('/media/map.jpg');
    expect(dialog().querySelector('li.right')?.textContent).toContain('Sweden');
  });

  it('show info pages, and number the questions without them', async () => {
    await managing('anna', detail());
    await press(filled(t.quiz.openNamed, { name: 'Capitals of the north' }));
    const heading = {
      id: 'page',
      design: {
        rows: [[{ id: 'a', blocks: [{ id: 'b', block: 'text', text: 'Part 2' }] }]],
        asks: [],
      },
    };
    await answer('GET', '/api/admin/quizzes/q', {
      ...QUIZ,
      questions: [heading, ...QUIZ.questions],
    });

    const headings = [...dialog().querySelectorAll('h4')].map((each) => each.textContent!.trim());
    expect(headings.slice(0, 2)).toEqual([
      editorTexts.editor.page,
      filled(editorTexts.editor.question, { number: 1 }),
    ]);
    expect(dialogText()).toContain('Part 2');
  });

  it('are deleted after a yes, and keep their place; files that went with them say so', async () => {
    await reading();

    await press(t.quiz.delete);
    await press(quizTexts.confirmDelete);
    await noContent('DELETE', '/api/admin/quizzes/q');
    await overviewAnswer();
    // Not yet removed by the server, which still lists it.
    await answer('GET', '/api/admin/users/3', detail({ quizzes: [] }));
    await overviewAnswer();

    const quiz = page.querySelector('[data-quiz="q"]')!;
    expect(quiz.querySelector('.outcome')!.textContent).toContain(t.users.deleted);
    expect(file('f.jpg').querySelector('.outcome')!.textContent).toContain(t.users.deleted);
    expect(row('3').textContent).toContain(
      filled(t.users.owns, {
        quizzes: 0,
        files: 0,
        size: '0 kB',
      }),
    );
  });

  it('can be left when one is found to be gone while it is being deleted', async () => {
    await managing();
    await press(filled(t.quiz.openNamed, { name: 'Capitals of the north' }));
    await press(t.quiz.delete);
    await press(quizTexts.confirmDelete);
    await refused('GET', '/api/admin/quizzes/q', 404, 'quiz_not_found');
    await overviewAnswer();
    await answer('GET', '/api/admin/users/3', detail({ quizzes: [] }));
    await overviewAnswer();

    expect(button(t.user.close).getAttribute('aria-disabled')).toBe('false');
    await press(t.user.close);
    expect(page.querySelector('dialog')).toBeNull();
  });

  it('counts one already gone as deleted', async () => {
    await managing();
    await press(filled(t.quiz.openNamed, { name: 'Capitals of the north' }));
    await refused('GET', '/api/admin/quizzes/q', 404, 'quiz_not_found');
    await overviewAnswer();
    await answer('GET', '/api/admin/users/3', detail({ quizzes: [] }));
    await overviewAnswer();

    expect(page.querySelector('[data-quiz="q"] .outcome')).not.toBeNull();
  });
});

describe('A user’s files', () => {
  const beach = { file: 'f.jpg', name: 'beach.jpg', bytes: 312000, inUse: false, quizzes: [] };

  it('show their size and use, and one in use cannot be deleted', async () => {
    const used = { ...beach, inUse: true, quizzes: [{ id: 'q', title: 'Capitals' }] };
    await managing('anna', detail({ files: [used] }));

    expect(file('f.jpg').textContent).toContain('305 kB');
    expect(file('f.jpg').textContent).toContain('Capitals');
    expect(file('f.jpg').textContent).toContain(t.file.inUse);
    const remove = button(filled(quizFiles.deleteNamed, { name: 'beach.jpg' }));
    expect(remove.getAttribute('aria-disabled')).toBe('true');
    remove.click();
    await render();
    expect(dialogText()).not.toContain(quizFiles.confirmDelete);
  });

  it('are deleted after a yes, and keep their place', async () => {
    await managing();

    await press(filled(quizFiles.deleteNamed, { name: 'beach.jpg' }));
    await press(quizFiles.confirmDelete);
    await noContent('DELETE', '/api/admin/media/f.jpg');
    await overviewAnswer();

    expect(file('f.jpg').querySelector('.outcome')!.textContent).toContain(t.users.deleted);
    expect(document.activeElement).toBe(file('f.jpg').querySelector('.outcome'));
  });

  it('say so when one has come into use meanwhile', async () => {
    await managing();
    await press(filled(quizFiles.deleteNamed, { name: 'beach.jpg' }));
    await press(quizFiles.confirmDelete);

    await refused('DELETE', '/api/admin/media/f.jpg', 409, 'media_in_use');
    await answer('GET', '/api/admin/users/3', detail({ files: [{ ...beach, inUse: true }] }));
    await overviewAnswer();

    expect(file('f.jpg').textContent).toContain(quizFiles.inUseByGame);
  });
});

describe('The dialog of a user', () => {
  const escape = () => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    dialog().querySelector('button')!.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('stays open while a reset is under way, so that the password is not lost', async () => {
    await managing();
    await press(t.user.reset);
    await press(t.reset.yes);

    expect(escape()).toBe(true);
    await press(t.user.close);
    // As a browser that closes it all the same.
    dialog().close();
    await render();
    expect(dialog().open).toBe(true);

    await answer('POST', '/api/admin/users/3/password', { password: 'kalle-anka-42' });
    expect(dialogText()).toContain('kalle-anka-42');
    // A press on Escape as it arrived was not meant for it.
    expect(escape()).toBe(true);
    await settle();
    await render();
    expect(escape()).toBe(false);
  });

  it('stays open while a deletion is under way', async () => {
    await managing();
    await press(t.user.delete);
    await press(t.delete.yes);

    await press(t.user.close);
    expect(dialog().open).toBe(true);

    await noContent('DELETE', '/api/admin/users/3');
    await overviewAnswer();
    expect(page.querySelector('dialog')).toBeNull();
  });
});

describe('Question types', () => {
  const item = (id: string) => page.querySelector<HTMLElement>(`[data-type="${id}"]`)!;

  it('lists all with their maker, and only those of hosts can be renamed', async () => {
    await loggedIn(USERS, [READY, questionType()]);

    expect(item('mine').textContent).toContain(filled(t.types.maker, { name: 'anna' }));
    expect(item('mine').querySelector('.rename')).not.toBeNull();
    expect(item('ready').querySelector('.rename')).toBeNull();
    expect(item('ready').querySelector('.hide')).not.toBeNull();
  });

  it('hides and shows again', async () => {
    await loggedIn(USERS, [READY]);

    await press(filled(quizTypes.hideNamed, { name: 'Ready one' }));
    const sent = request('PATCH', '/api/admin/question-types/ready');
    expect(sent.request.body).toEqual({ hidden: true });
    sent.flush({ ...READY, hidden: true });
    await render();

    expect(item('ready').querySelector('.tag')!.classList).not.toContain('unseen');
    await press(filled(quizTypes.showNamed, { name: 'Ready one' }));
    await answer('PATCH', '/api/admin/question-types/ready', READY);
    expect(item('ready').querySelector('.tag')!.classList).toContain('unseen');
  });

  it('renames one that a host made', async () => {
    await loggedIn(USERS, [questionType()]);

    await press(filled(quizTypes.renameNamed, { name: 'Nordic country' }));
    await type('#name-mine', 'North');
    item('mine').querySelector<HTMLButtonElement>('[type=submit]')!.click();
    await render();
    const sent = request('PATCH', '/api/admin/question-types/mine');
    expect(sent.request.body).toEqual({ name: 'North' });
    sent.flush(questionType({ name: 'North' }));
    await render();

    expect(item('mine').querySelector('h4')!.textContent).toContain('North');
    expect(text()).toContain(filled(quizTypes.renamed, { name: 'North' }));
  });

  it('deletes one that a host made after asking, and has no button for a built-in one', async () => {
    await loggedIn(USERS, [questionType(), READY]);
    expect(item('ready').querySelector('.delete')).toBeNull();

    await press(filled(quizTypes.deleteNamed, { name: 'Nordic country' }));
    expect(page.querySelector('dialog')!.textContent).toContain(quizTypes.deleteText);
    await press(quizTexts.cancel);
    expect(item('mine')).not.toBeNull();

    await press(filled(quizTypes.deleteNamed, { name: 'Nordic country' }));
    await press(quizTexts.confirmDelete);
    await answer('DELETE', '/api/admin/question-types/mine', null, 204);

    expect(item('mine')).toBeNull();
    expect(text()).toContain(filled(quizTypes.deleted, { name: 'Nordic country' }));
    // The row that takes its place.
    expect(document.activeElement).toBe(item('ready').querySelector('button'));
  });
});

describe('The space used', () => {
  it('is shown with its limit', async () => {
    await open('/admin');
    await overviewAnswer({ used: 5 * 1024 ** 2, max: 100 * 1024 ** 3 });
    await listsAnswer([], []);
    await typesAnswer();

    expect(text()).toContain(filled(quizFiles.used, { used: '5 MB', max: '100 GB' }));
  });
});

describe('Users who are administrators', () => {
  it('are made and removed in the dialog, and the list says which they are', async () => {
    await managing();

    await press(t.user.makeAdministrator);
    const made = request('PUT', '/api/admin/users/3/administrator');
    expect(made.request.body).toEqual({ administrator: true });
    made.flush(null, { status: 204, statusText: 'OK' });
    await render();

    expect(dialogText()).toContain(t.users.administrator);
    expect(document.querySelector('[data-user="3"]')!.textContent).toContain(t.users.administrator);
    await press(t.user.removeAdministrator);
    await answer('PUT', '/api/admin/users/3/administrator', null, 204);
    expect(dialogText()).toContain(t.user.makeAdministrator);
    expect(document.querySelector('[data-user="3"]')!.textContent).not.toContain(
      t.users.administrator,
    );
  });

  it('are offered no logout here when in by their own login', async () => {
    await loggedIn(USERS, [], { ownLogin: true });

    expect(document.body.textContent).not.toContain(t.logOut);
  });
});

describe('The test of the live connection', () => {
  const card = () => page.querySelector('app-admin-live')!;
  const result = () => card().querySelector('[role=status]')!.textContent!;

  it('says that it works when a connection opens, and what may stop it when none does', async () => {
    useFakeSockets();
    await loggedIn();

    await press(t.live.test);
    expect(socket().url).toContain('/api/live');
    expect(result()).toContain(t.live.testing);
    socket().onopen!();
    await render();
    expect(result()).toContain(t.live.works);

    await press(t.live.test);
    socket().close();
    await render();
    expect(result()).toContain(en.game.blockedHost);
    expect(card().querySelector('a')!.href).toContain('going-online.md');
    vi.unstubAllGlobals();
  });
});
