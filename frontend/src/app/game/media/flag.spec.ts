import en from '../../../../public/i18n/en.json';
import { close, filled, open, page, render, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { LiveQuestion } from '../game-state';
import { question } from '../../testing/questions';
import { DesignBlock } from '../design/design';

const PIN = '482913';

/** "Which is it?", answered with two flags. */
function flags(closed: boolean): LiveQuestion {
  const asked = question();
  const [words, answers] = asked.design.rows;
  const flag = (id: string, file: string, country: string): DesignBlock => ({
    id,
    block: 'media',
    kind: 'flag',
    file,
    width: 1600,
    height: 1067,
    ...(closed ? { country } : {}),
  });
  return {
    ...asked,
    design: {
      rows: [
        words,
        [{ ...answers[0], blocks: [flag('a', 'aaaa.webp', 'NO'), flag('b', 'bbbb.webp', 'SE')] }],
      ],
      asks: [{ id: 'k1', do: 'click' as const, pick: 'one' as const, blocks: ['a', 'b'] }],
    },
  };
}

const names = () =>
  [...page.querySelectorAll('.d-picture img')].map((img) => img.getAttribute('alt'));

describe('A flag on the screens', () => {
  beforeEach(() => useFakeSockets());
  afterEach(close);

  it('is named only once the question is closed', async () => {
    localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'token');
    await open(`/host/${PIN}`);
    await accept();
    const state = {
      role: 'host' as const,
      playing: true,
      players: [],
      questionNumber: 1,
      answers: { received: 0, expected: 1 },
    };
    await send({ ...state, revision: 1, state: 'QUESTION_OPEN', question: flags(false) });
    await until(() => expect(names()).toHaveLength(2));
    const flag = filled(en.media.flag, {});
    expect(names()).toEqual([flag, flag]);
    expect(page.innerHTML).not.toMatch(/Norway|Sweden/);

    await send({
      ...state,
      revision: 2,
      state: 'QUESTION_CLOSED',
      question: flags(true),
      solution: { k1: ['a'] },
    });
    await render();
    expect(names()).toEqual(
      ['Norway', 'Sweden'].map((country) => filled(en.media.flagOf, { country })),
    );
  });
});
