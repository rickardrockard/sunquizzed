import { TestBed } from '@angular/core/testing';
import { provideTranslations } from '../../i18n/provide-translations';
import { Design } from './design';
import { mostPoints } from './parts';
import { Worth } from './worth';

const two: Design = {
  rows: [
    [
      {
        id: 'a1',
        blocks: [
          { id: 'f', block: 'field' },
          { id: 'g', block: 'field' },
          { id: 'x', block: 'text', text: 'One' },
          { id: 'y', block: 'text', text: 'Two' },
        ],
      },
    ],
  ],
  asks: [
    { id: 'k1', do: 'type', blocks: ['f'], points: 1 },
    { id: 'k2', do: 'type', blocks: ['g'] },
    { id: 'k3', do: 'place', blocks: ['x', 'y'], points: 5 },
  ],
};

async function told(design: Design, maxPoints: number) {
  const fixture = TestBed.createComponent(Worth);
  fixture.componentRef.setInput('design', design);
  fixture.componentRef.setInput('maxPoints', maxPoints);
  await fixture.whenStable();
  const page = fixture.nativeElement as HTMLElement;
  return [...page.querySelectorAll('p, li')].map((each) =>
    each.textContent!.replace(/\s+/g, ' ').trim(),
  );
}

describe('What the answers can give', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideTranslations()] }));

  it('says the points of each answer, and which are for each right one', async () => {
    expect(await told(two, 3)).toEqual([
      'Each answer gives:',
      'Field 1: 1 point',
      'Field 2: 3 points',
      'The line: 5 points for each right one',
    ]);
    expect(mostPoints(two, 3)).toBe(14);
  });

  it('calls a field by the host’s words right before it, cut where they are long', async () => {
    const long = 'The year in which the song was first released';
    const named: Design = {
      rows: [
        [
          {
            id: 'a1',
            blocks: [
              { id: 't1', block: 'text', text: 'Artist: ' },
              { id: 'f', block: 'field' },
              { id: 't2', block: 'text', text: long },
              { id: 'g', block: 'field' },
              { id: 'h', block: 'field' },
            ],
          },
        ],
      ],
      asks: ['f', 'g', 'h'].map((id) => ({ id: `k-${id}`, do: 'type', blocks: [id], points: 5 })),
    };

    expect(await told(named, 5)).toEqual([
      'Each answer gives:',
      'Artist: 5 points',
      `${long.slice(0, 39)}…: 5 points`,
      'Field 3: 5 points',
    ]);
  });

  it('does not call a field by what is answered with, nor by a clue', async () => {
    const telling: Design = {
      rows: [
        [
          {
            id: 'pick',
            blocks: [
              { id: 'o', block: 'text', text: 'Abba' },
              { id: 'f', block: 'field' },
              { id: 'm', block: 'text', text: 'Moon landing' },
              { id: 'g', block: 'field' },
              { id: 'd', block: 'text', text: 'Paris' },
              { id: 'h', block: 'field' },
              { id: 'c', block: 'text', text: 'A clue', step: 2 },
              { id: 'i', block: 'field' },
            ],
          },
          {
            id: 'group',
            blocks: [
              { id: 'n', block: 'text', text: 'Fruit' },
              { id: 'j', block: 'field' },
            ],
          },
        ],
      ],
      asks: [
        { id: 'k0', do: 'click', blocks: ['o'], points: 1 },
        { id: 'k1', do: 'place', blocks: ['m'] },
        { id: 'k2', do: 'drag', blocks: ['x'], to: ['d'] },
        { id: 'k3', do: 'drag', blocks: ['y'], to: ['group'] },
        ...['f', 'g', 'h', 'i', 'j'].map((id) => ({ id: `k-${id}`, do: 'type', blocks: [id] })),
      ],
    };

    expect((await told(telling, 3)).filter((line) => line.startsWith('Field'))).toEqual(
      [1, 2, 3, 4, 5].map((number) => `Field ${number}: 3 points`),
    );
  });

  it('says the points by how many are right', async () => {
    const counted: Design = { ...two, pointsByCount: [1, 3, 5, 7] };
    expect(await told(counted, 7)).toEqual([
      'Points by how many are right:',
      '1 right: 1 point',
      '2 right: 3 points',
      '3 right: 5 points',
      '4 right: 7 points',
    ]);
    expect(mostPoints(counted, 7)).toBe(7);
  });

  it('folds a long list, which then says the most it can give', async () => {
    const counted: Design = { ...two, pointsByCount: [1, 2, 3, 4, 5, 6, 7] };
    const fixture = TestBed.createComponent(Worth);
    fixture.componentRef.setInput('design', counted);
    fixture.componentRef.setInput('maxPoints', 7);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('summary')!.textContent).toContain('up to 7');
    expect(page.querySelector('details')!.open).toBe(false);
  });

  const plain = two.asks.map((ask) => ({ ...ask, points: undefined }));

  it.each([
    ['wrong only', { wrong: 5 }, ['Each wrong: −5 points']],
    ['missed only', { wrong: 0, missed: 1 }, ['Each missed: −1 point']],
    ['both', { wrong: 1, missed: 2 }, ['Each wrong: −1 point', 'Each missed: −2 points']],
    ['none', { wrong: 0, missed: 0 }, []],
  ])('says what is taken away: %s', async (_, minus, lines) => {
    expect(await told({ ...two, asks: plain, minus }, 3)).toEqual(lines);
  });

  it('says what is taken away after the points of each answer, also under a folded list', async () => {
    const minus = { wrong: 2 };
    expect((await told({ ...two, minus }, 3)).at(-1)).toBe('Each wrong: −2 points');

    const long = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...plain[0], id: `k${n}`, points: n }));
    const fixture = TestBed.createComponent(Worth);
    fixture.componentRef.setInput('design', { ...two, asks: long, minus });
    fixture.componentRef.setInput('maxPoints', 3);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const folded = page.querySelector('details')!;
    expect(folded.textContent).not.toContain('Each wrong');
    expect(page.textContent).toContain('Each wrong: −2 points');
  });

  it('takes nothing away with one part, by number right, or where no points count', async () => {
    const minus = { wrong: 2, missed: 2 };
    expect(await told({ ...two, asks: [plain[0]], minus }, 3)).toEqual([]);
    const counted = { ...two, asks: plain, pointsByCount: [1, 3], minus };
    expect((await told(counted, 3)).some((line) => line.startsWith('Each wrong'))).toBe(false);

    const fixture = TestBed.createComponent(Worth);
    fixture.componentRef.setInput('design', { ...two, asks: plain, minus });
    fixture.componentRef.setInput('maxPoints', 3);
    fixture.componentRef.setInput('counted', false);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent!.trim()).toBe('');
  });

  it('says nothing where each right part gives the same', async () => {
    const asks = two.asks.map((ask) => ({ ...ask, points: undefined }));
    expect(await told({ ...two, asks }, 3)).toEqual([]);
  });

  it('calls several groups of choices by their texts, else by their numbers', async () => {
    const block = (id: string, text: string) => ({ id, block: 'text', text });
    const groups: Design = {
      rows: [
        [
          {
            id: 'a1',
            blocks: [
              block('t', 'Which country?'),
              block('b1', 'Norway'),
              block('b2', 'Sweden'),
              block('c1', 'Oslo'),
              block('c2', 'Bergen'),
            ],
          },
        ],
      ],
      asks: [
        { id: 'k1', do: 'click', blocks: ['b1', 'b2'], points: 2 },
        { id: 'k2', do: 'click', blocks: ['c1', 'c2'] },
      ],
    };

    expect(await told(groups, 3)).toEqual([
      'Each answer gives:',
      'Which country: 2 points',
      'Choice 2: 3 points',
    ]);
  });
});
