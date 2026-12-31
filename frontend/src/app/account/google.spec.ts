import { afterEach, describe, expect, it } from 'vitest';
import en from '../../../public/i18n/en.json';
import help from '../help/help.en.json';
import invites from '../invite/texts.en.json';
import {
  answer,
  close,
  open,
  page,
  press,
  registers,
  render,
  signedIn,
  until,
} from '../testing/harness';
import lazy from './texts.en.json';

const anna = { username: 'anna', google: true };
const texts = lazy.myGoogle;
const connect = '/api/login/keycloak?connect=google&returnTo=%2Faccount&language=en';
const withGoogle = '/api/login/keycloak?with=google&returnTo=%2F&language=en';

const link = (href: string) => page.querySelector(`a[href="${href}"]`);
const said = () => page.textContent!.replace(/\s+/g, ' ');

afterEach(close);

describe('Google on "Your account"', () => {
  const account = async (url: string, body: object | null, status = 200) => {
    signedIn(anna);
    await open(url);
    await answer('GET', '/api/account/google', body, status);
    await render();
  };

  it('offers to link it, and says where to remove the app after a deletion', async () => {
    await account('/account', { linked: false });
    expect(link(connect)!.textContent!.trim()).toBe(texts.connect);
    expect(said()).not.toContain(texts.on);

    await press(lazy.myAccount.delete);
    expect(said()).toContain(lazy.myAccount.google);
  });

  it('explains it beside the heading', async () => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true;
    };
    await account('/account', { linked: false });
    const name = `[aria-label="Help: ${help.google.title}"]`;
    await until(() => expect(page.querySelector(name)).not.toBeNull());

    page.querySelector<HTMLElement>(name)!.click();
    await render();
    expect(page.querySelector('dialog')!.textContent).toContain(help.google.text[1]);
  });

  it('says that it is on', async () => {
    await account('/account', { linked: true });
    expect(said()).toContain(texts.on);
    expect(link(connect)).toBeNull();
  });

  it.each([
    ['success', true, texts.success],
    ['cancelled', false, texts.cancelled],
    ['error', false, texts.error],
  ])('says how linking went: %s', async (outcome, linked, message) => {
    await account(`/account?google=${outcome}`, { linked });
    expect(said()).toContain(message);
  });

  it.each([
    ['success', false],
    ['cancelled', true],
    ['anything', false],
  ])('does not believe an address that the answer denies: %s', async (outcome, linked) => {
    await account(`/account?google=${outcome}`, { linked });
    for (const message of [texts.success, texts.cancelled, texts.error]) {
      expect(said()).not.toContain(message);
    }
  });

  it('says that the login service does not answer', async () => {
    await account('/account', { code: 'login_unavailable' }, 503);
    expect(said()).toContain(en.errors.login_unavailable);
    expect(link(connect)).toBeNull();
  });

  it('is not there while Google is off', async () => {
    signedIn({ username: 'anna' });
    await open('/account');
    await press(lazy.myAccount.delete);
    expect(said()).not.toContain('Google');
    // Nothing is asked: the check after each test fails on a request that is left.
  });
});

describe('Google for one with an invite', () => {
  const invite = async (account: object | null) => {
    signedIn(account);
    await open('/invite#token');
    await answer('POST', '/api/invite', {});
    await render();
  };

  it.each([{ google: true }, { lapsed: true, google: true }])('has a button: %o', async (who) => {
    await invite(who);
    expect(link(withGoogle)!.textContent!.trim()).toBe(invites.invite.google);
  });

  it('has none while it is off', async () => {
    await invite(null);
    expect(said()).not.toContain('Google');
  });
});

describe('Google after a refused registration', () => {
  it.each([
    [{ google: true }, true],
    [null, false],
  ])('tells whoever has an account how to link it: %o', async (who, told) => {
    signedIn(who);
    registers('registration_closed');
    await open('/?login=closed');
    await answer('GET', '/api/info', { message: 'Hi' });

    expect(said().includes(lazy.account.loginClosedGoogle)).toBe(told);
  });
});

describe('Google after a new password', () => {
  it('says why a login was refused', async () => {
    signedIn({ lapsed: true, google: true });
    await open('/?login=relink');
    await answer('GET', '/api/info', { message: 'Hi' });

    expect(said()).toContain(lazy.account.loginRelink);
    expect(said()).not.toContain(en.account.lapsed);
  });
});
