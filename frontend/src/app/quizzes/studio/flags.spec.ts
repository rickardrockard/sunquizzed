import { answer, open, page, press, render, request, until } from '../../testing/harness';
import { COUNTRIES } from '../../testing/map';
import texts from '../texts.en.json';

const studio = texts.studio;

const FLAGS = {
  flags: [
    { country: 'AA', file: 'aaaa.webp', width: 1600, height: 1067 },
    { country: 'VV', file: 'vvvv.webp', width: 1600, height: 1600 },
  ],
};

async function start() {
  await open('/quizzes/q1/studio/new');
  await until(() =>
    request('GET', '/api/quizzes/q1').flush({
      id: 'q1',
      title: 'Flags',
      version: 7,
      updatedAt: '2027-01-02T10:00:00Z',
      timing: 'speed',
      playback: 'host',
      questions: [],
    }),
  );
  await answer('GET', '/api/question-types', { questionTypes: [] });
  [...page.querySelectorAll<HTMLButtonElement>('app-studio-starts .card-button')]
    .find((card) => card.textContent!.includes(texts.studio.empty))!
    .click();
  await render();
}

async function addFlag() {
  page.querySelector<HTMLButtonElement>('app-block-menu .add')!.click();
  await render();
  [...page.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]
    .find((item) => item.querySelector('strong')!.textContent === studio.addFlag)!
    .click();
  await render();
}

/** The map's and the flags' files, which the first flag block asks for. */
async function arrive() {
  await until(() => request('GET', '/api/flags').flush(FLAGS));
  await until(() => {
    const map = request('GET', '/api/info');
    map.flush({ mapVersion: 'v1' });
  });
  await until(() => request('GET', '/api/map/v1/countries.json').flush(COUNTRIES));
  await until(() => request('GET', '/api/map/v1/facts.json').flush({ VV: { also: ['Dot'] } }));
}

const searches = () => [
  ...page.querySelectorAll<HTMLInputElement>('app-studio-flag input[type=text]'),
];
async function type(field: HTMLInputElement, value: string) {
  field.value = value;
  field.dispatchEvent(new Event('input'));
  await render();
}
const suggestions = () => [...page.querySelectorAll<HTMLButtonElement>('.d-suggestion')];

describe('A flag in the studio', () => {
  it('is added from the menu, found by another name, and saved as a flag', async () => {
    await start();
    await addFlag();
    await arrive();
    const [field] = searches();
    await until(() => {
      expect(field.placeholder).toBe(studio.flag.find);
    });
    expect(document.activeElement).toBe(field);

    await type(field, 'do');
    expect(suggestions().map((each) => each.textContent!.trim().split(/\s{2,}/)[0])).toHaveLength(
      1,
    );
    expect(suggestions()[0].querySelector('img')!.getAttribute('src')).toBe('/media/vvvv.webp');
    suggestions()[0].click();
    await render();
    expect(field.value).toBe('Tiny');
    expect(page.querySelector('app-studio-flag .shown img')!.getAttribute('src')).toBe(
      '/media/vvvv.webp',
    );
  });

  it('takes one more flag as the next answer, and says which each holds', async () => {
    await start();
    await addFlag();
    await arrive();
    await until(() => {
      expect(searches()[0].placeholder).toBe(studio.flag.find);
    });
    await type(searches()[0], 'lar');
    suggestions()[0].click();
    await render();
    page.querySelector<HTMLInputElement>('.switch input')!.click();
    await render();
    await press(studio.addAnswer);
    expect(searches()).toHaveLength(2);
    expect(searches()[1].labels![0].textContent!.trim()).toBe('Flag, answer B');
    await type(searches()[1], 'tin');
    suggestions()[0].click();
    await render();

    page.querySelector<HTMLButtonElement>('.rightb')!.click();
    await render();
    await press(studio.save);
    const { design } = request('POST', '/api/quizzes/q1/questions?version=7').request.body;
    expect(design.rows[0][0].blocks).toEqual([
      expect.objectContaining({ block: 'media', kind: 'flag', file: 'aaaa.webp' }),
      expect.objectContaining({ block: 'media', kind: 'flag', file: 'vvvv.webp' }),
    ]);
  });

  it('goes between the field and what is suggested under it with the arrow keys', async () => {
    await start();
    await addFlag();
    await arrive();
    const [field] = searches();
    await until(() => {
      expect(field.placeholder).toBe(studio.flag.find);
    });
    await type(field, 'lar');
    const arrow = (key: string) =>
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

    arrow('ArrowDown');
    expect(document.activeElement).toBe(suggestions()[0]);
    arrow('ArrowUp');
    expect(document.activeElement).toBe(field);
  });

  it('says which country the right flag is, where each answer has its own points', async () => {
    const flag = (id: string, file: string) => ({ id, block: 'media', kind: 'flag', file });
    const click = (id: string, ...blocks: string[]) => ({
      id,
      do: 'click',
      blocks,
      pick: 'one',
      right: [blocks[1]],
    });
    await open('/quizzes/q1/studio/one');
    await until(() =>
      request('GET', '/api/quizzes/q1').flush({
        id: 'q1',
        title: 'Flags',
        version: 7,
        updatedAt: '2027-01-02T10:00:00Z',
        timing: 'speed',
        playback: 'host',
        questions: [
          {
            id: 'one',
            timeLimitSeconds: 30,
            readingTimeSeconds: 3,
            maxPoints: 500,
            design: {
              rows: [
                [
                  {
                    id: 'a1',
                    blocks: ['f1', 'f2'].map((id, i) => flag(id, ['aaaa', 'vvvv'][i] + '.webp')),
                  },
                ],
                [{ id: 'a2', blocks: ['t1', 't2'].map((id) => ({ id, block: 'text', text: id })) }],
              ],
              asks: [click('k1', 'f1', 'f2'), click('k2', 't1', 't2')],
            },
          },
        ],
      }),
    );
    await answer('GET', '/api/question-types', { questionTypes: [] });
    await render();
    page.querySelector<HTMLInputElement>('input[value=asks]')!.click();
    await render();
    await arrive();

    await until(() => {
      const rows = [...page.querySelectorAll('.one-ask .verbatim')].map((row) => row.textContent);
      expect(rows).toEqual(['Tiny', 't2']);
    });
  });
});
