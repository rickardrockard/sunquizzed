import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { provideTranslations } from '../i18n/provide-translations';
import { DragBoard, Goal, Placing } from './drag-board';

// The states are written by hand, from "Dragging" and "Several parts" in
// docs/contracts/studio.md: things and places come sorted by id until the question is closed.
const things = [
  { id: 'r1', block: 'text', text: 'Riga' },
  { id: 'r2', block: 'text', text: 'Oslo' },
  { id: 'r3', block: 'media', file: 'f.jpg', width: 800, height: 600 },
];
const pairs: Goal[] = [
  { id: 'l1', blocks: [{ id: 'l1', block: 'text', text: 'Norway' }] },
  { id: 'l2', blocks: [{ id: 'l2', block: 'text', text: 'Latvia' }] },
  { id: 'l3', blocks: [{ id: 'l3', block: 'text', text: 'Iceland' }] },
];

describe('dragging', () => {
  let fixture: ComponentFixture<DragBoard>;
  let page: HTMLElement;
  let changes: Placing[];
  const set = (name: string, value: unknown) => fixture.componentRef.setInput(name, value);

  async function board(inputs: Record<string, unknown> = {}): Promise<void> {
    TestBed.configureTestingModule({
      providers: [provideTranslations(), provideHttpClient()],
    });
    fixture = TestBed.createComponent(DragBoard);
    page = fixture.nativeElement;
    document.body.append(page);
    changes = [];
    fixture.componentInstance.changed.subscribe((value) => {
      changes.push(value);
      set('value', value);
    });
    for (const [name, value] of Object.entries({
      kind: 'pairs',
      things,
      goals: pairs,
      ...inputs,
    })) {
      set(name, value);
    }
    await fixture.whenStable();
  }

  afterEach(() => {
    page.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const name = (element: Element) =>
    element.querySelector('img')?.alt ?? element.querySelector('.words')!.textContent!.trim();
  const waiting = () =>
    [...page.querySelectorAll('.pool .thing:not(.away)')].map((each) => name(each));
  const goal = (id: string) => page.querySelector<HTMLElement>(`[data-drop="${id}"]`)!;
  const inPlace = (id: string) =>
    [...goal(id).querySelectorAll('.slot .thing:not(.room)')].map((each) => name(each));
  const thing = (id: string) => page.querySelector<HTMLButtonElement>(`[data-thing="${id}"]`)!;
  const words = () => page.textContent!.replace(/\s+/g, ' ');

  async function press(element: HTMLElement): Promise<void> {
    element.click();
    await fixture.whenStable();
  }
  const put = async (id: string, place: string) => {
    await press(thing(id));
    await press(goal(place).querySelector<HTMLElement>('.aim')!);
  };

  it('puts a thing with a press on it and a press on the place, and says so', async () => {
    await board();
    expect(waiting()).toEqual(['Riga', 'Oslo', 'Picture 1']);
    await press(thing('r2'));
    expect(thing('r2').getAttribute('aria-pressed')).toBe('true');
    expect(goal('l1').textContent).toContain('Put here');
    expect(goal('l1').querySelector('.aim')!.getAttribute('aria-label')).toBe('Put in Norway');
    await press(goal('l1').querySelector<HTMLElement>('.aim')!);
    expect(changes).toEqual([{ r2: 'l1' }]);
    expect(inPlace('l1')).toEqual(['Oslo']);
    expect(waiting()).toEqual(['Riga', 'Picture 1']);
    expect(page.querySelector('[role="status"]')!.textContent).toBe('Oslo is in Norway.');
    // Its room in the pool stays, so that nothing moves.
    expect(page.querySelectorAll('.pool .thing')).toHaveLength(3);
  });

  it('takes one back with a press on it, and swaps with another in hand', async () => {
    await board({ value: { r1: 'l2' } });
    await press(thing('r1'));
    expect(changes).toEqual([{}]);
    expect(document.activeElement).toBe(thing('r1'));
    // It is still in hand.
    await press(goal('l1').querySelector<HTMLElement>('.aim')!);
    await press(thing('r2'));
    await press(thing('r1'));
    expect(changes.at(-1)).toEqual({ r2: 'l1' });
    expect(waiting()).toEqual(['Riga', 'Picture 1']);
  });

  it('lets an area of sorting take any number', async () => {
    const groups: Goal[] = [
      { id: 'a2', blocks: [{ id: 'h1', block: 'text', text: 'Mammals' }] },
      { id: 'a3', blocks: [{ id: 'h2', block: 'text', text: 'Birds' }] },
    ];
    await board({ kind: 'sort', goals: groups });
    await put('r1', 'a3');
    await put('r2', 'a3');
    expect(changes.at(-1)).toEqual({ r1: 'a3', r2: 'a3' });
    expect(inPlace('a3')).toEqual(['Riga', 'Oslo']);
  });

  it('lets go of what is in hand with Escape, and takes no press once locked', async () => {
    await board();
    await press(thing('r1'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(thing('r1').getAttribute('aria-pressed')).toBe('false');
    set('value', { r1: 'l1' });
    set('locked', true);
    await fixture.whenStable();
    await press(thing('r2'));
    await press(goal('l1').querySelector<HTMLElement>('.thing:not(.room)')!);
    expect(page.querySelector('.aim')).toBeNull();
    expect(changes).toEqual([]);
    expect(inPlace('l1')).toEqual(['Riga']);
  });

  function pointer(element: Element, type: string, x: number, y: number): void {
    element.dispatchEvent(
      Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }), {
        pointerId: 1,
        pointerType: 'touch',
      }),
    );
  }

  async function drag(from: Element, to: Element | null): Promise<void> {
    document.elementsFromPoint = () => (to ? [to] : []);
    pointer(from, 'pointerdown', 10, 10);
    pointer(from, 'pointermove', 60, 60);
    pointer(from, 'pointerup', 60, 60);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  it('puts a thing that is dragged to a place, and takes it back to the pool', async () => {
    await board();
    await drag(thing('r1'), goal('l2'));
    expect(changes).toEqual([{ r1: 'l2' }]);
    // The click that a browser sends after a drag is no press.
    thing('r1').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(changes).toHaveLength(1);
    // But the next press is one, however soon it comes.
    pointer(thing('r2'), 'pointerdown', 5, 5);
    pointer(thing('r2'), 'pointerup', 5, 5);
    thing('r2').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await fixture.whenStable();
    expect(thing('r2').getAttribute('aria-pressed')).toBe('true');
    thing('r2').click();
    await fixture.whenStable();
    await drag(thing('r1'), page.querySelector('.pool'));
    expect(changes.at(-1)).toEqual({});
    await drag(thing('r2'), null);
    expect(changes).toHaveLength(2);
    expect(document.querySelector('.flying')).toBeNull();
  });

  it('makes the click that Chromium drops for a press soon after a drag', async () => {
    await board();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    let clicks = 0;
    elsewhere.addEventListener('click', () => clicks++);
    await drag(thing('r1'), goal('l2'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    pointer(elsewhere, 'pointerdown', 5, 5);
    pointer(elsewhere, 'pointerup', 5, 5);
    vi.advanceTimersByTime(100);
    expect(clicks).toBe(1);
    // With the browser's own click there is none more.
    pointer(elsewhere, 'pointerdown', 5, 5);
    vi.advanceTimersByTime(1);
    pointer(elsewhere, 'pointerup', 5, 5);
    elsewhere.click();
    vi.advanceTimersByTime(100);
    expect(clicks).toBe(2);
    elsewhere.remove();
  });

  it('shows once closed the right places, what was wrong and missed, and points', async () => {
    await board({
      value: { r1: 'l2', r2: 'l2' },
      locked: true,
      solution: { r1: 'l2', r2: 'l1', r3: 'l3' },
      shares: { r1: 1, r2: 0 },
      maxPoints: 1,
      minus: { wrong: 2 },
    });
    expect(page.querySelector('.pool')).toBeNull();
    expect(goal('l2').textContent).toMatch(/Riga\s*Right\s*\+1 point/);
    expect(goal('l1').textContent).toMatch(/Oslo\s*Wrong: you put it in Latvia\s*-2 points/);
    expect(goal('l3').textContent).toMatch(/Missed\s*0 points/);
    expect(page.querySelectorAll('button')).toHaveLength(0);
  });

  it('shows on the big screen things and places, and once closed how many knew each', async () => {
    await board({ screen: 'stage' });
    expect(waiting()).toEqual(['Riga', 'Oslo', 'Picture 1']);
    expect(words()).toContain('Norway');
    expect(page.querySelectorAll('button')).toHaveLength(0);
    set('solution', { r1: 'l2', r2: 'l1', r3: 'l3' });
    set('counts', { r1: 11 });
    set('total', 24);
    await fixture.whenStable();
    expect(goal('l2').textContent).toMatch(/Riga\s*11 of 24/);
    expect(goal('l1').textContent).toMatch(/Oslo\s*0 of 24/);
  });
});
