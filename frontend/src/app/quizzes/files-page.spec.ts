import texts from './texts.en.json';
import { answer, button, close, filled, open, page, press, render } from '../testing/harness';
import { answerFiles, listed, mediaFile } from '../testing/media';

const files = texts.files;
const used = mediaFile('used.jpg', 'flag.jpg', {
  inUse: true,
  quizzes: [{ id: 'q1', title: 'Flags' }],
});
const unused = mediaFile('unused.mp3', 'song.mp3', { bytes: 1024 ** 2 });
const playing = mediaFile('game.mp4', 'film.mp4', { inUse: true });

const remove = () => button(filled(files.deleteNamed, { name: 'song.mp3' }));
const names = () => [...page.querySelectorAll('h2')].map((h) => h.textContent?.trim());

async function start(): Promise<void> {
  await open('/files');
  await answerFiles(used, unused, playing);
}

describe('your files', () => {
  afterEach(() => close());

  it('lists the files, what uses them and how much room they take', async () => {
    await start();
    expect(names()).toEqual(['flag.jpg', 'song.mp3', 'film.mp4']);
    expect(page.textContent).toContain(filled(files.used, { used: '2 MB', max: '100 GB' }));
    expect(page.querySelector('a.quiz')?.getAttribute('href')).toBe('/quizzes/q1');
    expect(page.textContent).toContain(files.unused);
    expect(page.textContent).toContain(files.inUse);
    expect(page.textContent).toContain(files.inUseByGame);
  });

  it("shows the room that is one's own, where the server says", async () => {
    await open('/files');
    const own = { ownUsed: 2 * 1024 ** 2, ownMax: 10 * 1024 ** 3 };
    await answer('GET', '/api/media', { ...listed(used, unused), ...own });
    expect(page.textContent).toContain(filled(files.own, { used: '2 MB', max: '10 GB' }));
    expect(page.textContent).toContain(filled(files.used, { used: '2 MB', max: '100 GB' }));

    remove().click();
    await render();
    await press(files.confirmDelete);
    await answer('DELETE', '/api/media/unused.mp3', null, 204);
    expect(page.textContent).toContain(filled(files.own, { used: '1 MB', max: '10 GB' }));
  });

  it("says nothing of one's own room with a server that does not send it", async () => {
    await start();
    expect(page.textContent).not.toContain(files.own.split('{{')[0]);
  });

  it('does not delete a file in use', async () => {
    await start();
    button(filled(files.deleteNamed, { name: 'flag.jpg' })).click();
    await render();
    expect(page.textContent).not.toContain(files.confirmDelete);
  });

  it('deletes a file after a question', async () => {
    await start();
    remove().click();
    await render();
    await press('Cancel');
    remove().click();
    await render();
    await press(files.confirmDelete);
    await answer('DELETE', '/api/media/unused.mp3', null, 204);
    expect(names()).toEqual(['flag.jpg', 'film.mp4']);
    expect(page.textContent).toContain(filled(files.used, { used: '1 MB', max: '100 GB' }));
  });

  it('keeps a file that was taken into use meanwhile', async () => {
    await start();
    remove().click();
    await render();
    await press(files.confirmDelete);
    await answer('DELETE', '/api/media/unused.mp3', { code: 'media_in_use' }, 409);
    await answerFiles(used, { ...unused, inUse: true, quizzes: used.quizzes }, playing);
    expect(names()).toContain('song.mp3');
    expect(remove().getAttribute('aria-disabled')).toBe('true');
  });
});
