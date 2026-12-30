import linkTexts from '../invite/link-texts.en.json';
import { SETTLE } from '../game/settle';
import {
  answer,
  button,
  close,
  filled,
  handsOut,
  open,
  page,
  press,
  render,
  signedIn,
} from '../testing/harness';
import lazy from './texts.en.json';

const t = lazy.myInvites;
const TOKEN = 'Jx3q9Vb1kR7mT5nW2sYc8hLdP4fGzA6uE0oIiQvXtKj';
const LATER = '2027-01-13T06:02:09Z';
const one = { id: 'i1', expiresAt: LATER };

const text = () => page.textContent!.replace(/\s+/g, ' ');
const section = () => page.querySelector('app-account-invites section');
const row = (id: string) => page.querySelector<HTMLElement>(`[data-invite="${id}"]`)!;
const left = (count: number) => filled(t.left, { count });
const cancelOne = () => row('i1').querySelector('button')!;

async function account(own: object | undefined) {
  signedIn({ username: 'anna' });
  handsOut(own);
  await open('/account');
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

beforeEach(() => localStorage.clear());
afterEach(close);

describe('The invites of a user', () => {
  it('are not spoken of to one who has none', async () => {
    await account({ left: 0, invites: [] });

    expect(section()).toBeNull();
    expect(text()).not.toContain(t.title);
  });

  it('are not spoken of while the server does not say', async () => {
    await account(undefined);
    await answer('GET', '/api/invites', { code: 'internal_error' }, 500);

    expect(section()).toBeNull();
  });

  it('show how many are left, and a new link once', async () => {
    await account({ left: 1, publicUrl: 'https://quiz.example.com', invites: [] });
    expect(text()).toContain(left(1));

    await press(t.make);
    handsOut({ left: 0, publicUrl: 'https://quiz.example.com', invites: [one] });
    await answer('POST', '/api/invites', { ...one, token: TOKEN }, 201);

    expect(page.querySelector('dialog .link')!.textContent!.trim()).toBe(
      `https://quiz.example.com/invite#${TOKEN}`,
    );
    expect(text()).toContain(t.warning);
    await new Promise((resolve) => setTimeout(resolve, SETTLE + 20));
    await press(linkTexts.inviteLink.done);
    expect(text()).not.toContain(TOKEN);
    expect(text()).toContain(t.none);
    expect(button(t.make).getAttribute('aria-disabled')).toBe('true');
    expect(row('i1')).not.toBeNull();
  });

  it('hand a link to another app where the browser can', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('', 'AbortError'));
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    try {
      await account({ left: 1, invites: [] });
      await press(t.make);
      await answer('POST', '/api/invites', { ...one, token: TOKEN }, 201);
      await press(linkTexts.inviteLink.share);

      expect(share).toHaveBeenCalledWith({ url: `${location.origin}/invite#${TOKEN}` });
      expect(text()).not.toContain(linkTexts.inviteLink.notShared);
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });

  it('are cancelled after a question, and the row keeps its place', async () => {
    await account({ left: 0, invites: [one] });

    cancelOne().click();
    await render();
    expect(text()).toContain(t.cancelText);
    handsOut({ left: 1, invites: [] });
    await press(t.cancelYes);
    await answer('DELETE', '/api/invites/i1', null, 204);

    expect(row('i1').textContent).toContain(t.cancelled);
    expect(text()).toContain(left(1));
  });

  it('say when a link had been used or had run out before it was cancelled', async () => {
    await account({ left: 0, invites: [one] });
    cancelOne().click();
    await render();
    handsOut({ left: 0, invites: [] });
    await press(t.cancelYes);
    await answer('DELETE', '/api/invites/i1', { code: 'invite_not_found' }, 404);

    expect(page.querySelector('[role=alert]')!.textContent).toContain(t.gone);
    expect(row('i1').textContent).toContain(t.ended);
    expect(text()).toContain(t.none);
  });

  it('mark a link that stopped working while the page was away', async () => {
    await account({ left: 0, invites: [one] });

    handsOut({ left: 0, invites: [] });
    window.dispatchEvent(new Event('online'));
    await render();

    expect(row('i1').textContent).toContain(t.ended);
  });

  it('say when none are left after all', async () => {
    await account({ left: 1, invites: [] });
    await press(t.make);
    handsOut({ left: 0, invites: [] });
    await answer('POST', '/api/invites', { code: 'no_invites_left' }, 409);

    expect(page.querySelector('[role=alert]')!.textContent).toContain(t.none);
    expect(button(t.make).getAttribute('aria-disabled')).toBe('true');
  });
});
