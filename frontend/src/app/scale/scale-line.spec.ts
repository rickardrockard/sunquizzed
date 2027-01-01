import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { provideTranslations } from '../i18n/provide-translations';
import { Places, ScaleClosed, ScaleRule, ScaleThing } from './scale';
import { ScaleLine } from './scale-line';

const things: ScaleThing[] = [
  { id: 'a', text: 'Moon landing' },
  { id: 'b', text: 'Berlin Wall' },
  { id: 'c', text: 'Euro' },
];

let fixture: ComponentFixture<ScaleLine>;
let page: HTMLElement;
let sent: Places[];

async function show(inputs: {
  places?: Places;
  locked?: boolean;
  closed?: ScaleClosed;
  rule?: ScaleRule;
}) {
  TestBed.configureTestingModule({ providers: [provideTranslations()] });
  fixture = TestBed.createComponent(ScaleLine);
  page = fixture.nativeElement;
  fixture.componentRef.setInput('scale', { min: 1900, max: 2000 });
  fixture.componentRef.setInput('rule', inputs.rule ?? 'near');
  fixture.componentRef.setInput('things', things);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  sent = [];
  fixture.componentInstance.moved.subscribe((places) => sent.push(places));
  await fixture.whenStable();
}

const held = () => page.querySelector('.held .thing')?.textContent?.trim();
const placed = (name: string) =>
  [...page.querySelectorAll<HTMLButtonElement>('.placed')].find((each) =>
    each.textContent!.includes(name),
  )!;
/** A finger or button down and up again on the same spot. */
async function tap(element: Element, clientY = 0) {
  for (const type of ['pointerdown', 'pointerup']) {
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY }));
  }
  await fixture.whenStable();
}
/** Nothing is laid out: the line starts at 0, and its marks are 26 px from its ends. */
function pressAt(position: number) {
  const line = page.querySelector<HTMLElement>('.line')!;
  return tap(line, 26 + position * (parseFloat(line.style.height) - 52));
}
async function key(element: Element, name: string, shiftKey = false) {
  element.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }));
  await fixture.whenStable();
}

describe('a scale on a phone', () => {
  it('places one thing after another by presses on the line', async () => {
    await show({});
    expect(held()).toBe('Moon landing');

    await pressAt(0.5);
    expect(sent.at(-1)).toEqual({ a: 1950 });
    expect(held()).toBe('Berlin Wall');

    await pressAt(0.5);
    expect(sent.at(-1)).toEqual({ a: 1950, b: 1950 });
    expect(placed('Moon landing').textContent).toContain('1950');
    expect(placed('Berlin Wall').style.top).not.toBe(placed('Moon landing').style.top);
  });

  it('moves the one placed last by minus and plus, and says where it is', async () => {
    await show({});
    await pressAt(0.5);

    page.querySelector<HTMLButtonElement>('[aria-label="Higher"]')!.click();
    await fixture.whenStable();

    expect(sent.at(-1)).toEqual({ a: 1951 });
    expect(page.querySelector('.fine strong')!.textContent).toBe('1951');
    expect(page.querySelector('[aria-live]')!.textContent).toBe('Moon landing: 1951');
  });

  it('moves a taken thing to where the line is pressed', async () => {
    await show({ places: { a: 1950, b: 1960, c: 1970 } });
    expect(page.querySelector('.held')!.textContent).toContain('All are placed.');
    await pressAt(0.1);
    expect(sent).toEqual([]);

    await tap(placed('Euro'));
    await pressAt(1);

    expect(sent.at(-1)).toEqual({ a: 1950, b: 1960, c: 2000 });
  });

  it('places and moves by the arrow keys, towards the end of the screen for later', async () => {
    await show({});
    const thing = page.querySelector('.held .thing')!;

    await key(thing, 'ArrowDown');
    expect(sent.at(-1)).toEqual({ a: 1950 });

    await key(placed('Moon landing'), 'ArrowUp');
    expect(sent.at(-1)).toEqual({ a: 1949 });
    await key(placed('Moon landing'), 'ArrowDown', true);
    expect(sent.at(-1)).toEqual({ a: 1954 });
    await key(placed('Moon landing'), 'End');
    expect(sent.at(-1)).toEqual({ a: 2000 });
  });

  it('takes up a thing from the keyboard, which clicks without a pointer', async () => {
    await show({ places: { a: 1950, b: 1960, c: 1970 } });

    placed('Euro').click();
    await fixture.whenStable();
    await pressAt(0);

    expect(sent.at(-1)).toEqual({ a: 1950, b: 1960, c: 1900 });
  });

  it('does not place when a finger has moved, as to scroll', async () => {
    await show({});
    const line = page.querySelector('.line')!;

    line.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientY: 30 }));
    line.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientY: 90 }));

    expect(sent).toEqual([]);
  });

  it('offers nothing to take while the question is read', async () => {
    await show({ locked: false });
    fixture.componentRef.setInput(
      'things',
      things.map(({ id }) => ({ id, hidden: true })),
    );
    await fixture.whenStable();

    expect(page.querySelector('.held .thing')).toBeNull();
    expect(page.textContent).not.toContain('All are placed.');
  });

  it('keeps a draft that comes from the server', async () => {
    await show({ places: { b: 1989 } });

    expect(placed('Berlin Wall').textContent).toContain('1989');
    expect(held()).toBe('Moon landing');
  });

  it('moves nothing once locked', async () => {
    await show({ places: { a: 1950 }, locked: true });

    await pressAt(1);
    await key(placed('Moon landing'), 'ArrowDown');
    page.querySelector<HTMLButtonElement>('.fine button')?.click();

    expect(sent).toEqual([]);
  });

  it('says once closed what is right, what one placed and how far off, in words and icons', async () => {
    await show({
      places: { a: 1967, b: 1989 },
      closed: {
        values: { a: 1969, b: 1989, c: 1999 },
        shares: { a: 0.9, b: 1 },
        points: { a: 900, b: 1000, c: 0 },
      },
    });

    const moon = placed('Moon landing').textContent!.replace(/\s+/g, ' ');
    expect(moon).toContain('Right: 1969 You: 1967 2 off +900');
    expect(placed('Moon landing').querySelector('use')!.getAttribute('href')).toBe('#check');
    expect(placed('Berlin Wall').textContent).toContain('Exactly right');
    expect(placed('Euro').textContent).toContain('Missed');
    expect(page.querySelector('.panel')).toBeNull();
  });

  it('says how far off a year is, in years', async () => {
    await show({ places: { a: 999, b: 1988 }, closed: { values: { a: 1969, b: 1989, c: 1999 } } });
    fixture.componentRef.setInput('scale', { min: 0, max: 2000, years: true });
    await fixture.whenStable();

    expect(placed('Moon landing').textContent).toContain('970 years off');
    expect(placed('Berlin Wall').textContent).toContain('1 year off');
  });

  it('says once closed the right place in an order, and one’s own', async () => {
    await show({
      rule: 'order',
      places: { a: 1990, b: 1950, c: 1999 },
      closed: { values: { a: 1969, b: 1989, c: 1999 } },
    });

    expect(placed('Moon landing').textContent!.replace(/\s+/g, ' ')).toContain(
      'Right place: 1 of 3 yours: 2',
    );
  });
});

describe('a falling scale on a phone', () => {
  it('moves as it is seen by keys and buttons, and says what the button does', async () => {
    await show({});
    fixture.componentRef.setInput('scale', { min: 0, max: 5000, falling: true });
    await fixture.whenStable();
    await pressAt(0.2);
    expect(sent.at(-1)).toEqual({ a: 4000 });

    // Down and right are towards the end of the line, where the numbers are small.
    await key(placed('Moon landing'), 'ArrowRight');
    expect(sent.at(-1)!['a']).toBeLessThan(4000);
    await key(placed('Moon landing'), 'Home');
    expect(sent.at(-1)).toEqual({ a: 5000 });

    const buttons = [...page.querySelectorAll<HTMLButtonElement>('.fine .step')];
    expect(buttons.map((each) => each.getAttribute('aria-label'))).toEqual(['Higher', 'Lower']);
    buttons[1].click();
    await fixture.whenStable();
    expect(sent.at(-1)!['a']).toBeLessThan(5000);
  });
});
