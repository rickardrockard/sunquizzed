import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import en from '../../../public/i18n/en.json';
import {
  answer,
  button,
  close,
  filled,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  signedIn,
} from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import lazy from './texts.en.json';

const anna = { username: 'anna' };
const HOST_TOKEN = 'sunquizzed.token.host.111111';

const text = () => page.textContent!.replace(/\s+/g, ' ');
const heading = () => page.querySelector('h1')?.textContent?.trim();
const alert = () => page.querySelector('[role=alert]')?.textContent?.replace(/\s+/g, ' ').trim();

/** Confirms, up to where the request to delete has been sent. */
async function confirmed() {
  localStorage.setItem(HOST_TOKEN, 'host');
  localStorage.setItem('sunquizzed.nickname', 'Anna');
  signedIn(anna);
  await open('/account');
  await press(lazy.myAccount.delete);
  await press(lazy.myAccount.confirm);
}

const deletion = (status: number, code?: string) =>
  answer('DELETE', '/api/account', code ? { code } : null, status);

beforeEach(() => localStorage.clear());
afterEach(close);

describe('Deleting the account', () => {
  it('asks first, saying what goes and what hosts keep', async () => {
    signedIn(anna);
    await open('/account');
    expect(text()).toContain(filled(en.account.loggedInAs, { name: 'anna' }));
    expect(text()).not.toContain(lazy.myAccount.confirm);

    await press(lazy.myAccount.delete);

    for (const part of ['quizzes', 'played', 'hosted', 'final'] as const) {
      expect(text()).toContain(lazy.myAccount[part]);
    }
    await press(en.quizzes.cancel);
    expect(text()).not.toContain(lazy.myAccount.confirm);
    // Nothing is sent: the check after each test fails on a request that is left.
  });

  it('deletes, and forgets the games as a logout does', async () => {
    await confirmed();
    await press(lazy.myAccount.confirm);
    expect(text()).toContain(lazy.myAccount.deleting);
    signedIn(null);

    await deletion(204);

    expect(heading()).toBe(lazy.myAccount.deleted);
    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
    expect(localStorage.getItem('sunquizzed.nickname')).toBeNull();
  });

  it('says that the account is there when the deletion is refused, and can try again', async () => {
    await confirmed();

    await deletion(403, 'csrf_failed');
    await render();

    expect(alert()).toContain(lazy.myAccount.refused);
    expect(alert()).toContain(en.errors.csrf_failed);
    expect(localStorage.getItem(HOST_TOKEN)).toBe('host');
    await press(lazy.myAccount.confirm);
    await deletion(204);
    expect(heading()).toBe(lazy.myAccount.deleted);
  });

  it('gives no games back over a logout made while it was refused', async () => {
    await confirmed();
    localStorage.setItem('sunquizzed.loggedOut', 'another tab');

    await deletion(403, 'csrf_failed');
    await render();

    expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
  });

  it('offers a login in a new tab when the login has ended', async () => {
    await confirmed();

    await deletion(401, 'login_required');

    expect(alert()).toContain(lazy.myAccount.loginEnded);
    expect(page.querySelector('[role=alert] a')!.getAttribute('target')).toBe('_blank');
  });

  it('does not delete someone else who has logged in meanwhile', async () => {
    signedIn(anna);
    await open('/account');
    await press(lazy.myAccount.delete);
    signedIn({ username: 'bo' });

    await press(lazy.myAccount.confirm);
    await render();

    // Nothing is sent: the check after each test fails on a request that is left.
    expect(heading()).toBe(en.away.otherUser);
  });

  describe('when the answer is lost', () => {
    async function lost(then: object | null | undefined) {
      await confirmed();
      signedIn(then);
      await loseConnection('DELETE', '/api/account');
    }

    /** The account page as before: the whole confirmation, asked for anew. */
    async function deletesAgain() {
      expect(text()).not.toContain(lazy.myAccount.confirm);
      await press(lazy.myAccount.delete);
      expect(text()).toContain(filled(en.account.loggedInAs, { name: 'anna' }));
      expect(text()).toContain(lazy.myAccount.final);
      await press(lazy.myAccount.confirm);
    }

    it('does not say that the account is there while it may still be being deleted', async () => {
      await lost(anna);

      expect(alert()).toContain(lazy.myAccount.unreachableTitle);
      expect(alert()).toContain(lazy.myAccount.unreachable);
      expect(localStorage.getItem(HOST_TOKEN)).toBeNull();

      await press(lazy.myAccount.check);
      await render();
      expect(alert()).toContain(lazy.myAccount.unreachable);
      expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
    });

    it('deletes once more after the whole confirmation again', async () => {
      await lost(anna);

      await deletesAgain();
      await deletion(204);

      expect(heading()).toBe(lazy.myAccount.deleted);
    });

    it.each([
      [503, 'database_unavailable'],
      [403, 'csrf_failed'],
    ])('still does not know after a second try answered %i %s', async (status, code) => {
      await lost(anna);
      await deletesAgain();

      await deletion(status, code);
      await render();

      expect(alert()).toContain(lazy.myAccount.unreachable);
      expect(text()).not.toContain(lazy.myAccount.refused);
      expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
    });
    it('says how to find out when the login is gone', async () => {
      await lost({ lapsed: true });

      expect(heading()).toBe(lazy.myAccount.endedTitle);
      expect(text()).toContain(lazy.myAccount.ended);
      expect(text()).not.toContain(lazy.myAccount.deleted);
      expect(localStorage.getItem(HOST_TOKEN)).toBeNull();
    });

    it('never guesses while the server does not answer, and asks again', async () => {
      await lost(undefined);
      await loseConnection('GET', '/api/account');
      expect(text()).toContain(lazy.myAccount.unreachable);
      // Nothing says that there is an account to delete.
      expect(text()).not.toContain(lazy.myAccount.confirm);

      await press(lazy.myAccount.check);
      expect(heading()).toBe(lazy.myAccount.checking);
      signedIn({ lapsed: true });
      await answer('GET', '/api/account', { lapsed: true });

      expect(heading()).toBe(lazy.myAccount.endedTitle);
    });

    it('does not say that nothing was deleted when a second try is refused', async () => {
      await lost(anna);
      await press(lazy.myAccount.delete);
      signedIn({ lapsed: true });

      await press(lazy.myAccount.confirm);
      await render();

      expect(heading()).toBe(lazy.myAccount.endedTitle);
    });
  });

  describe('and another user', () => {
    const bo = { username: 'bo' };
    const go = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await render();
    };

    it.each([
      ['is still listed', anna],
      ['could not be asked about', undefined],
    ])('sees nothing of an unknown outcome of an account that %s', async (_, then) => {
      await confirmed();
      signedIn(then);
      await loseConnection('DELETE', '/api/account');
      if (!then) {
        await loseConnection('GET', '/api/account');
      }
      signedIn(bo);

      await go('/history');
      await answer('GET', '/api/results/played', { games: [] });
      await go('/account');
      await render();

      expect(text()).toContain(filled(en.account.loggedInAs, { name: 'bo' }));
      expect(text()).not.toContain(lazy.myAccount.unreachable);
      expect(text()).not.toContain(lazy.myAccount.confirm);
    });

    it('sees nothing of it when the tab comes back into view', async () => {
      await confirmed();
      signedIn(undefined);
      await loseConnection('DELETE', '/api/account');
      await loseConnection('GET', '/api/account');
      signedIn(bo);

      window.dispatchEvent(new Event('focus'));
      await render();

      expect(text()).not.toContain(lazy.myAccount.unreachable);
      expect(text()).toContain(filled(en.account.loggedInAs, { name: 'bo' }));
    });

    it('does not inherit that the other’s deletion may be done', async () => {
      await confirmed();
      signedIn(anna);
      await loseConnection('DELETE', '/api/account');
      signedIn(bo);
      await go('/');
      await answer('GET', '/api/info', { message: 'Hi' });
      await go('/account');
      await press(lazy.myAccount.delete);
      await press(lazy.myAccount.confirm);

      await deletion(401, 'login_required');

      expect(alert()).toContain(lazy.myAccount.loginEnded);
    });
  });

  describe('sends the request to delete', () => {
    /** Confirms, with the question of who is here still unanswered. */
    async function asking() {
      signedIn(anna);
      await open('/account');
      await press(lazy.myAccount.delete);
      signedIn(undefined);
      await press(lazy.myAccount.confirm);
    }

    afterEach(() => (document.cookie = 'XSRF-TOKEN=; max-age=0'));

    it('with the proof of before it asked who is here, which a login replaces', async () => {
      document.cookie = 'XSRF-TOKEN=of-anna';
      await asking();
      document.cookie = 'XSRF-TOKEN=of-bo';

      await answer('GET', '/api/account', anna);

      const sent = request('DELETE', '/api/account');
      expect(sent.request.headers.get('X-XSRF-TOKEN')).toBe('of-anna');
      sent.flush({ code: 'csrf_failed' }, { status: 403, statusText: 'Forbidden' });
      signedIn({ username: 'bo' });
      await render();
      expect(text()).toContain(filled(en.account.loggedInAs, { name: 'bo' }));
      expect(text()).not.toContain(lazy.myAccount.refused);
    });

    it('not when the page has been left', async () => {
      await asking();
      const asked = request('GET', '/api/account');

      await TestBed.inject(Router).navigateByUrl('/nowhere');
      await render();

      expect(asked.cancelled).toBe(true);
      // Nothing is sent: the check after each test fails on a request that is left.
    });
  });

  it('says who is here after deleting, when someone logged in meanwhile', async () => {
    await confirmed();
    signedIn({ username: 'bo' });

    await deletion(204);

    expect(heading()).toBe(lazy.myAccount.title);
    expect(text()).toContain(filled(en.account.loggedInAs, { name: 'bo' }));
    expect(text()).not.toContain(lazy.myAccount.deleted);
  });

  it('drops a late answer about another user’s deletion', async () => {
    await confirmed();
    signedIn(undefined);
    await loseConnection('DELETE', '/api/account');
    // Asked about Anna, and answered only after Bo has confirmed his own.
    const late = request('GET', '/api/account');
    signedIn({ username: 'bo' });
    window.dispatchEvent(new Event('focus'));
    await render();
    await press(lazy.myAccount.delete);
    await press(lazy.myAccount.confirm);
    await render();

    late.flush(anna);
    await render();

    expect(text()).toContain(lazy.myAccount.deleting);
    expect(heading()).toBe(lazy.myAccount.title);
    signedIn(null);
    await deletion(204);
    expect(heading()).toBe(lazy.myAccount.deleted);
  });

  it('sends nothing when another user is shown by the time the answer comes', async () => {
    signedIn(anna);
    await open('/account');
    await press(lazy.myAccount.delete);
    signedIn(undefined);
    await press(lazy.myAccount.confirm);
    const asked = request('GET', '/api/account');
    signedIn({ username: 'bo' });
    window.dispatchEvent(new Event('focus'));
    await render();

    // Sent before Bo logged in, and only now here.
    asked.flush(anna);
    await render();

    // Nothing is sent: the check after each test fails on a request that is left.
  });

  describe('when this browser hosts a game', () => {
    const warning = () =>
      [...page.querySelectorAll('.banner')].find((each) =>
        each.textContent!.includes(lazy.myAccount.hosting),
      );
    const shown = () => !!warning() && !warning()!.classList.contains('unseen');
    const confirmation = async () => {
      useFakeSockets();
      localStorage.setItem(HOST_TOKEN, 'host');
      signedIn(anna);
      await open('/account');
      await press(lazy.myAccount.delete);
      await accept();
    };

    it.each(['LOBBY', 'QUESTION_OPEN', 'LEADERBOARD'] as const)(
      'warns before deleting while the game is in %s',
      async (state) => {
        await confirmation();
        // There from the start, so that the answer moves nothing.
        const room = warning();
        expect(room).toBeDefined();
        expect(shown()).toBe(false);

        await send({ role: 'host', state });

        expect(shown()).toBe(true);
        expect(warning()).toBe(room);
      },
    );

    it('does not warn about a finished game', async () => {
      await confirmation();

      await send({ role: 'host', state: 'FINISHED' });

      expect(shown()).toBe(false);
    });

    it('asks again each time the confirmation opens', async () => {
      await confirmation();
      await send({ role: 'host', state: 'LOBBY' });

      await press(en.quizzes.cancel);
      await press(lazy.myAccount.delete);
      expect(shown()).toBe(false);
      await accept();
      await send({ role: 'host', state: 'FINISHED' });

      expect(shown()).toBe(false);
    });

    it('leaves no room for a warning in a browser that hosts nothing', async () => {
      useFakeSockets();
      signedIn(anna);
      await open('/account');

      await press(lazy.myAccount.delete);

      expect(warning()).toBeUndefined();
    });
  });

  it('asks a guest to log in', async () => {
    signedIn(null);
    await open('/account');

    expect(text()).toContain(lazy.myAccount.loginTitle);
    expect(() => button(lazy.myAccount.delete)).toThrow();
  });
});

describe('The way to the administration', () => {
  it('is there for an administrator and for no other user', async () => {
    signedIn(anna);
    await open('/account');
    expect(text()).not.toContain(lazy.myAccount.administration);
    close();

    TestBed.resetTestingModule();
    signedIn({ ...anna, administrator: true });
    await open('/account');

    expect(page.querySelector('a[href="/admin"]')!.textContent).toContain(
      lazy.myAccount.administration,
    );
  });
});
