import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideTranslations } from '../i18n/provide-translations';
import { ScaleBoard } from './scale-board';

async function show(inputs: Record<string, unknown>) {
  TestBed.configureTestingModule({ providers: [provideTranslations()] });
  const fixture = TestBed.createComponent(ScaleBoard);
  const all = {
    scale: { min: 1900, max: 2000 },
    rule: 'near',
    things: [
      { id: 'a', text: 'Berlin Wall' },
      { id: 'b', text: 'Moon landing' },
    ],
    ...inputs,
  };
  for (const [name, value] of Object.entries(all)) {
    fixture.componentRef.setInput(name, value);
  }
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('a scale on the big screen', () => {
  it('shows the things and the scale while the question is open', async () => {
    const page = await show({});

    expect(page.querySelectorAll('.pool li')).toHaveLength(2);
    expect(page.querySelector('.axis')!.textContent).toContain('1960');
    expect(page.querySelector('.truth')).toBeNull();
  });

  it('shows once closed everyone’s marks and what is right, in order', async () => {
    const page = await show({
      closed: { values: { a: 1989, b: 1969 } },
      given: [
        { nickname: 'Åsa', places: { a: 1989, b: 1969 }, share: 1 },
        { nickname: 'Bo', places: { a: 1950 }, share: 0.1 },
      ],
    });

    const rows = [...page.querySelectorAll('.row')];
    expect(rows.map((row) => row.querySelector('.name')!.textContent!.trim())).toEqual([
      'Moon landing',
      'Berlin Wall',
    ]);
    expect(rows[1].querySelector('.is')!.textContent).toBe('1989');
    expect(rows[1].querySelectorAll('.dot')).toHaveLength(2);
    expect(page.querySelector('.sum')!.textContent).toContain('1 of 2 had it all right');
  });
});

describe('what a closed scale says of the answers', () => {
  const closed = { values: { a: 1989, b: 1969 } };

  it('says that nobody placed anything where that is known', async () => {
    const page = await show({ closed, given: [] });

    expect(page.querySelector('.sum')!.textContent).toContain('Nobody placed');
  });

  it('says nothing of it where the answers are not known', async () => {
    const page = await show({ closed });

    expect(page.querySelector('.sum')).toBeNull();
  });
});

describe('a scale on a narrow screen', () => {
  it('has each end on a line of its own where they have no room beside each other', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(110);
    const page = await show({ scale: { min: -5000, max: 500, years: true } });

    const ends = [...page.querySelectorAll('.mark')];
    expect(ends[0].classList).not.toContain('below');
    expect(ends.at(-1)!.classList).toContain('below');
    expect(page.querySelector('.axis')!.classList).toContain('stacked');
    width.mockRestore();
  });

  it('writes only the numbers that fit on its axis', async () => {
    // jsdom lays nothing out.
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(160);
    const page = await show({});

    const written = [...page.querySelectorAll('.mark')].map((mark) => mark.textContent);
    expect(written[0]).toBe('1900');
    expect(written.at(-1)).toBe('2000');
    expect(written.length).toBeLessThan(6);
    width.mockRestore();
  });
});
