import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answer,
  close,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  until,
} from '../../testing/harness';
import { listed, mediaFile } from '../../testing/media';

// A link to YouTube in the studio, against answers written after docs/contracts/links.md.

const QUIZ = '/api/quizzes/q1';
const LINKS = '/api/media/links';

const question = {
  id: 'one',
  timeLimitSeconds: 30,
  readingTimeSeconds: 3,
  maxPoints: 500,
  design: {
    rows: [
      [{ id: 'a1', blocks: [{ id: 't', block: 'text', text: 'Which song?' }] }],
      [{ id: 'a2', blocks: [{ id: 'm', block: 'media', kind: 'sound' }] }],
      [
        {
          id: 'a3',
          blocks: [
            { id: 'x', block: 'text', text: 'Waterloo' },
            { id: 'y', block: 'text', text: 'Fernando' },
          ],
        },
      ],
    ],
    asks: [{ id: 'k1', do: 'click', blocks: ['x', 'y'], pick: 'one', right: ['x'] }],
  },
};

const fetching = (state: string, more: object = {}) => ({
  id: 'f1',
  as: 'sound',
  state,
  ...more,
});

async function start(links = true, under: object[] = []) {
  await open('/quizzes/q1/studio/one');
  await until(() =>
    request('GET', QUIZ).flush({
      id: 'q1',
      title: 'Songs',
      version: 7,
      updatedAt: '2026-12-30T10:00:00Z',
      timing: 'speed',
      playback: 'host',
      questions: [question],
    }),
  );
  await answer('GET', '/api/question-types', { questionTypes: [] });
  await until(() => request('GET', '/api/media').flush({ ...listed(), links }));
  if (links) {
    await answer('GET', LINKS, { links: under });
  }
}

/** The next time that it is asked how far things have come, a second later. */
async function asked(links: object[]) {
  await vi.waitFor(
    async () => {
      await render();
      request('GET', LINKS).flush({ links });
    },
    { timeout: 2500 },
  );
  await render();
}

const words = () => page.querySelector('app-studio-link')?.textContent!.replace(/\s+/g, ' ') ?? '';
async function write(selector: string, value: string) {
  const input = page.querySelector<HTMLInputElement>(`app-studio-link ${selector}`)!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
  await render();
}
async function send(url = 'https://youtu.be/dQw4w9WgXcQ') {
  await write('.url', url);
  page.querySelector<HTMLButtonElement>('app-studio-link .fetch')!.click();
  await render();
}
const failed = (status: number, code: string, errors?: object[]) => ({
  status,
  body: { code, errors },
});
async function refuse({ status, body }: ReturnType<typeof failed>) {
  request('POST', LINKS).flush(body, { status, statusText: 'Refused' });
  await render();
}

describe('a link in the studio', () => {
  beforeEach(() => {
    // jsdom plays nothing.
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    close();
  });

  it('is not mentioned where links are off', async () => {
    await start(false);

    expect(page.querySelector('app-studio-link')).toBeNull();
    expect(page.textContent).not.toContain('YouTube');
  });

  it('fetches the video or only its sound, shows how far it is, and takes the file', async () => {
    await start();
    page.querySelectorAll<HTMLInputElement>('app-studio-link input[type=radio]')[1].click();
    await send();
    const sent = request('POST', LINKS);
    expect(sent.request.body).toEqual({ url: 'https://youtu.be/dQw4w9WgXcQ', as: 'video' });
    sent.flush(fetching('waiting', { as: 'video' }), { status: 201, statusText: 'Created' });
    await render();
    await asked([fetching('waiting', { as: 'video' })]);
    expect(words()).toContain('Waiting for its turn');

    await asked([fetching('fetching', { percent: 41, title: 'Waterloo' })]);
    expect(words()).toContain('Waterloo');
    expect(words()).toContain('41');
    expect(page.querySelector<HTMLProgressElement>('app-studio-link progress')!.value).toBe(41);
    expect(words()).toContain('goes on even if this page is left');

    const file = mediaFile('new.mp4', 'Waterloo');
    await asked([fetching('done', { file, title: 'Waterloo' })]);
    // The block has the file, and the fetch is taken off the list.
    await answer('DELETE', `${LINKS}/f1`, null, 204);
    await asked([]);
    await until(() => request('GET', '/api/media').flush({ ...listed(file), links: true }));
    expect(page.querySelector('app-studio-playable video')!.getAttribute('src')).toBe(
      '/media/new.mp4',
    );
    expect(page.querySelector('app-studio-link progress')).toBeNull();
  });

  it('takes the field away when links have been turned off since, and says why', async () => {
    await start();
    await send();
    await refuse(failed(404, 'not_found'));

    expect(page.querySelector('app-studio-link input')).toBeNull();
    expect(words()).toContain('Links are turned off.');
  });

  it('offers a piece of what is too long', async () => {
    await start();
    await send();
    await answer('POST', LINKS, fetching('waiting'), 201);
    await asked([fetching('failed', { code: 'link_too_long', max: 310 })]);
    // The one that failed is taken off: the form says it.
    await answer('DELETE', `${LINKS}/f1`, null, 204);
    await asked([]);

    expect(words()).toContain('At most 5:10 fits');
    const value = (which: string) =>
      page.querySelector<HTMLInputElement>(`app-studio-link .${which}`)!.value;
    expect([value('from'), value('to')]).toEqual(['0:00', '5:10']);

    // An end before the start is not sent.
    await write('.from', '2:00');
    await write('.to', '1:00');
    await press('Fetch from the link');
    expect(words()).toContain('the end after the start');

    await write('.to', '3:30');
    await press('Fetch from the link');
    const again = request('POST', LINKS);
    expect(again.request.body).toMatchObject({ from: 120, to: 210 });
    again.flush(fetching('waiting'), { status: 201, statusText: 'Created' });
    await render();
    await asked([]);
  });

  it('says why nothing came', async () => {
    await start();
    await press('Fetch from the link');
    expect(words()).toContain('Paste a link');

    await send('https://example.com/song');
    await refuse(failed(400, 'validation_failed', [{ pointer: '/url', code: 'invalid' }]));
    expect(words()).toContain('not a link to a video on YouTube');

    await send();
    await refuse(failed(409, 'too_many_links'));
    expect(words()).toContain('Too many fetches');

    for (const [code, text] of [
      ['link_unavailable', 'private, removed'],
      ['link_timeout', 'more than 10 minutes'],
      ['metube_unavailable', 'MeTube does not answer'],
      ['own_storage_full', 'Your space is full'],
      ['unsupported_file', 'cannot be played'],
      ['something_new', 'The fetch failed'],
    ]) {
      await send();
      await answer('POST', LINKS, fetching('waiting'), 201);
      await asked([fetching('failed', { code })]);
      expect(words()).toContain(text);
      await press('Remove');
      await answer('DELETE', `${LINKS}/f1`, null, 204);
      await asked([]);
    }
  });

  it('shows what was under way when the page was left, which can be stopped', async () => {
    await start(true, [
      fetching('fetching', { percent: 7, title: 'Fernando' }),
      { ...fetching('done', { title: 'Old', file: mediaFile('o.m4a', 'o') }), id: 'f0' },
    ]);

    expect(words()).toContain('Fernando');
    expect(words()).not.toContain('Old');

    await press('Stop fetching');
    await answer('DELETE', `${LINKS}/f1`, null, 204);
    await asked([]);
    expect(words()).not.toContain('Fernando');
  });

  it('says when it cannot see how far a fetch is, and goes on asking', async () => {
    await start(true, [fetching('fetching', { percent: 7 })]);
    await vi.waitFor(
      async () => {
        await render();
        await loseConnection('GET', LINKS);
      },
      { timeout: 2500 },
    );
    expect(words()).toContain('cannot be seen');

    await asked([fetching('saving')]);
    expect(words()).not.toContain('cannot be seen');
    expect(words()).toContain('Checking the file');
  });
});
