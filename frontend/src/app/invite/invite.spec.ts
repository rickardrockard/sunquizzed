import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import en from '../../../public/i18n/en.json';
import lazy from '../account/texts.en.json';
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
  registers,
  render,
  request,
  signedIn,
  type,
  until,
} from '../testing/harness';
import texts from './texts.en.json';

const invite = texts.invite;
const anna = { username: 'anna' };
const lapsed = { lapsed: true };

afterEach(() => {
  close();
});

const links = () =>
  [...page.querySelectorAll('a')].map((a) => [a.textContent!.trim(), a.getAttribute('href')]);
const link = (name: string) => links().find(([text]) => text === name)?.[1];
const heading = () => page.querySelector('h1')!.textContent!.trim();
const login = '/api/login/keycloak?returnTo=%2F&language=en';
const registering = '/api/login/keycloak?register=true&returnTo=%2F&language=en';

describe('The start page, about registering', () => {
  it('offers one without an invite to request one, after a login that needed it', async () => {
    signedIn(lapsed);
    registers('invite_needed');
    await open('/?login=uninvited');
    await answer('GET', '/api/info', { message: 'Hi' });

    expect(page.textContent).toContain(lazy.start.noInviteYet);
    expect(link(lazy.start.requestInvite)).toBe('/request-invite');
    signedIn(null);
  });

  it.each([null, 'registration_closed'])(
    'does not offer a request after such a login when registration says %j',
    async (code) => {
      signedIn(lapsed);
      registers(code);
      await open('/?login=uninvited');
      await answer('GET', '/api/info', { message: 'Hi' });

      expect(link(lazy.start.requestInvite)).toBeUndefined();
      signedIn(null);
    },
  );

  it.each([
    [null, lazy.start.registerOpen],
    ['invite_needed', lazy.start.inviteNeeded],
    ['registration_closed', lazy.start.registrationClosed],
  ])('is as true where quizzes need a login: %j', async (code, said) => {
    registers(code);
    await open('/quizzes');
    await answer('GET', '/api/quizzes', { code: 'login_required' }, 401);

    expect(page.textContent).toContain(said);
    if (code) {
      expect(page.textContent).not.toContain(lazy.start.registerOpen);
    }
  });

  const start = async (code: string | null, url = '/') => {
    registers(code);
    await open(url);
    await answer('GET', '/api/info', { message: 'Hi' });
  };

  it('tells a guest to register on the login page when that can be done', async () => {
    await start(null);
    expect(page.textContent).toContain(lazy.start.registerOpen);
    expect(link(lazy.start.requestInvite)).toBeUndefined();
  });

  it('leads to requesting an invite when one is needed', async () => {
    await start('invite_needed');
    expect(page.textContent).toContain(lazy.start.inviteNeeded);
    expect(link(lazy.start.requestInvite)).toBe('/request-invite');
    expect(page.textContent).not.toContain(lazy.start.registerOpen);
  });

  it('says whom to ask when none can be requested', async () => {
    await start('registration_closed');
    expect(page.textContent).toContain(lazy.start.registrationClosed);
    expect(link(lazy.start.requestInvite)).toBeUndefined();
  });

  it('says nothing about registering when it cannot be told', async () => {
    await start('database_unavailable');
    expect(page.textContent).toContain(en.start.guest);
    for (const text of [lazy.start.registerOpen, lazy.start.inviteNeeded]) {
      expect(page.textContent).not.toContain(text);
    }
    expect(page.textContent).not.toContain(lazy.start.registrationClosed);
  });

  it('says nothing about registering to one who is logged in', async () => {
    signedIn(anna);
    await start('invite_needed');
    expect(page.textContent).not.toContain(lazy.start.inviteNeeded);
  });

  it('says how to finish after a registration without an invite', async () => {
    signedIn(lapsed);
    await start(null, '/?login=uninvited');
    expect(page.querySelector('[role=alert]')!.textContent).toContain(lazy.account.loginUninvited);
    expect(page.textContent).not.toContain(en.account.lapsed);
    expect(button(en.account.logOut)).toBeDefined();
  });

  it.each([
    [null, true],
    [anna, false],
  ])('says that an invite is needed to %o: %s', async (account, said) => {
    signedIn(account);
    await start('invite_needed', '/?login=closed');
    const alert = page.querySelector('[role=alert]')!;
    expect(alert.textContent).toContain(lazy.account.loginClosed);
    expect(alert.classList.contains('unseen')).toBe(!said);
    // The message says it all, so a guest is not told twice.
    expect(page.textContent).not.toContain(en.start.guest);
  });
});

describe('Requesting an invite', () => {
  const start = async () => {
    await open('/request-invite');
    await until(() => expect(page.querySelector('#email')).not.toBeNull());
  };
  const send = async (email: string) => {
    await type('#email', email);
    await press(invite.send);
  };

  it('sends the address once, and says only that it was received', async () => {
    await start();
    await send('  anna@example.com ');
    page.querySelector('form')!.requestSubmit();
    await render();

    const sent = request('POST', '/api/invite-requests');
    expect(sent.request.body).toEqual({ email: 'anna@example.com' });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();

    expect(heading()).toBe(invite.sentTitle);
    expect(page.textContent).toContain(invite.sentText);
    expect(page.querySelector('form')).toBeNull();
  });

  it.each(['', 'anna', 'anna@example'])('does not send "%s"', async (email) => {
    await start();
    await send(email);
    expect(page.querySelector('#email-error')!.textContent!.trim()).toBe(
      email ? invite.emailInvalid : en.errors.field.required,
    );
    http.expectNone('/api/invite-requests');
  });

  it('shows what the server finds wrong with the address', async () => {
    await start();
    await send('anna@example.com');
    await answer(
      'POST',
      '/api/invite-requests',
      { code: 'validation_failed', errors: [{ pointer: '/email', code: 'invalid' }] },
      400,
    );
    expect(page.querySelector('#email-error')!.textContent!.trim()).toBe(invite.emailInvalid);
  });

  it('says that none can be requested just now', async () => {
    await start();
    await send('anna@example.com');
    await answer('POST', '/api/invite-requests', { code: 'registration_closed' }, 403);
    expect(page.textContent).toContain(invite.requestClosed);
    expect(page.querySelector('form')).toBeNull();
  });

  it('says when the network has sent too many, and keeps the address', async () => {
    await start();
    await send('anna@example.com');
    await answer('POST', '/api/invite-requests', { code: 'too_many_attempts' }, 429);
    expect(page.textContent).toContain(invite.requestTooMany);
    expect(page.querySelector<HTMLInputElement>('#email')!.value).toBe('anna@example.com');
  });

  it('can be sent again when the connection was lost', async () => {
    await start();
    await send('anna@example.com');
    await loseConnection('POST', '/api/invite-requests');
    expect(page.textContent).toContain(en.errors.noAnswer);
    await press(invite.send);
    // The old error is not about this try.
    expect(page.textContent).not.toContain(en.errors.noAnswer);
    await answer('POST', '/api/invite-requests', null, 204);
    expect(heading()).toBe(invite.sentTitle);
  });
});

describe('An invite link', () => {
  const TOKEN = 'q1W2-e3R4_t5Y6';
  const start = async (url = `/invite#${TOKEN}`) => {
    await open(url);
    await until(() => expect(page.querySelector('app-invite-page h1')).not.toBeNull());
  };
  const answerValid = async (body: object = { email: 'anna@example.com' }) => {
    const sent = request('POST', '/api/invite');
    expect(sent.request.body).toEqual({ token: TOKEN });
    sent.flush(body);
    await render();
  };

  it('offers to register, and takes the token out of the address', async () => {
    await start();
    expect(page.textContent).toContain(invite.checking);
    await answerValid();

    expect(heading()).toBe(invite.validTitle);
    expect(page.textContent).toContain(filled(invite.saved, { email: 'anna@example.com' }));
    expect(link(invite.register)).toBe(registering);
    expect(link(invite.haveName)).toBe(login);
    expect(TestBed.inject(Router).url).toBe('/invite');
    expect(page.innerHTML).not.toContain(TOKEN);
    // The page has only just been opened: nothing has taken the focus.
    expect(document.activeElement).toBe(document.body);
  });

  it('says nothing of an address when the invite has none', async () => {
    await start();
    await answerValid({});
    expect(page.textContent).not.toContain('email address');
    expect(link(invite.register)).toBe(registering);
  });

  it('still works when the page is loaded again without the token', async () => {
    // As after a reload: the router brings back the state of the history entry, without a token.
    await open('/request-invite');
    await TestBed.inject(Router).navigateByUrl('/invite', { state: { invite: TOKEN } });
    await until(() => expect(page.querySelector('app-invite-page h1')).not.toBeNull());
    await answerValid();
    expect(heading()).toBe(invite.validTitle);
  });

  it('asks one who is logged in to log out first', async () => {
    signedIn(anna);
    await start();
    await answerValid();
    expect(page.textContent).toContain(filled(invite.loggedIn, { name: 'anna' }));
    expect(link(invite.register)).toBeUndefined();

    signedIn(null);
    await press(en.account.logOut);
    await answer('POST', '/api/logout', null, 204);
    await answerValid();
    expect(link(invite.register)).toBe(registering);
    expect(document.activeElement).toBe(page.querySelector('h1'));
  });

  it('lets a login that has ended go on with its user name, or log out', async () => {
    signedIn(lapsed);
    await start();
    await answerValid();
    expect(page.textContent).toContain(invite.lapsed);
    expect(link(invite.haveName)).toBe(login);
    expect(link(invite.register)).toBeUndefined();
    expect(page.textContent).toContain(en.account.logOut);
  });

  it('says that a link does not work', async () => {
    await start();
    await answer('POST', '/api/invite', { code: 'invite_not_found' }, 404);
    expect(page.textContent).toContain(invite.invalidText);
    expect(link(en.account.logIn)).toBe(login);
    expect(link(invite.register)).toBeUndefined();
  });

  it('says the same without a token, and asks the server nothing', async () => {
    await start('/invite');
    expect(page.textContent).toContain(invite.invalidText);
    http.expectNone('/api/invite');
  });

  it('tries again when the server could not be asked', async () => {
    await start();
    await loseConnection('POST', '/api/invite');
    expect(page.textContent).toContain(en.errors.noAnswer);
    await press(en.errors.retry);
    await answerValid();
    expect(heading()).toBe(invite.validTitle);
  });

  it('tells the server of the invite again when the tab comes back', async () => {
    await start();
    await answerValid();
    window.dispatchEvent(new Event('focus'));
    await render();
    await loseConnection('POST', '/api/invite');
    expect(heading()).toBe(invite.validTitle);
  });
});
