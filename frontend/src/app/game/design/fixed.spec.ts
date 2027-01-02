import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideTranslations } from '../../i18n/provide-translations';
import { COUNTRIES, useFakeCanvas } from '../../testing/map';
import { Design, DesignAnswer, FixedParts } from './design';
import { DesignView } from './design-view';

let fixture: ComponentFixture<DesignView>;
let page: HTMLElement;
let chosen: DesignAnswer[];

async function show(design: Design, answer: DesignAnswer, fixed: FixedParts) {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslations()],
  });
  fixture = TestBed.createComponent(DesignView);
  page = fixture.nativeElement;
  fixture.componentRef.setInput('design', design);
  fixture.componentRef.setInput('screen', 'phone');
  fixture.componentRef.setInput('answer', answer);
  fixture.componentRef.setInput('fixed', fixed);
  chosen = [];
  fixture.componentInstance.choose.subscribe((next) => chosen.push(next));
  await settle();
}

/** Not `whenStable`: the texts and the map's files are asked for, and only some are answered. */
async function settle() {
  await new Promise((done) => setTimeout(done));
  fixture.detectChanges();
}

const words = () => page.textContent!.replace(/\s+/g, ' ');
const press = async (element: Element) => {
  (element as HTMLElement).click();
  await settle();
};
const button = (text: string) =>
  [...page.querySelectorAll('button')].find((each) => each.textContent!.includes(text))!;

const texts = (...names: string[]) =>
  names.map((text) => ({ id: text.toLowerCase(), block: 'text', text }));

describe('parts that are fixed', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps what a card and a field were right about, and takes the rest', async () => {
    const design: Design = {
      rows: [
        [{ id: 'a1', blocks: texts('Red', 'Green') }],
        [{ id: 'a2', blocks: texts('Cat', 'Dog') }],
        [{ id: 'a3', blocks: [{ id: 'f', block: 'field' }] }],
      ],
      asks: [
        { id: 'k1', do: 'click', blocks: ['red', 'green'] },
        { id: 'k2', do: 'click', blocks: ['cat', 'dog'] },
        { id: 'k3', do: 'type', blocks: ['f'] },
      ],
    };
    await show(design, { k1: ['red'], k3: 'Oslo' }, { k1: true, k3: true });

    expect(button('Red').textContent).toContain('Red');
    expect(button('Green').getAttribute('aria-disabled')).toBe('true');
    expect(button('Red').closest('.di')!.textContent).toContain('Already right');
    // It was sent before: nothing waits to be.
    expect(words()).not.toContain('Not sent');
    expect(page.querySelector('input')).toBeNull();
    expect(words()).toMatch(/Oslo ?Already right/);

    await press(button('Green'));
    expect(chosen).toEqual([]);
    await press(button('Dog'));
    expect(chosen).toEqual([{ k1: ['red'], k2: ['dog'], k3: 'Oslo' }]);
  });

  it('leaves a thing that is where it belongs, and its place', async () => {
    const design: Design = {
      rows: [
        [
          { id: 'a1', blocks: texts('Sweden') },
          { id: 'a2', blocks: texts('Norway') },
        ],
        [{ id: 'a3', blocks: texts('Stockholm', 'Oslo') }],
      ],
      asks: [{ id: 'k1', do: 'drag', blocks: ['stockholm', 'oslo'], to: ['sweden', 'norway'] }],
    };
    await show(design, { k1: { stockholm: 'sweden' } }, { k1: ['stockholm'] });

    expect(page.querySelector('button[data-thing="stockholm"]:not(.away)')).toBeNull();
    expect(words()).toMatch(/Stockholm ?Already right/);
    // Its place takes no other, so there is nothing to press there.
    expect(page.querySelectorAll('.aim')).toHaveLength(1);

    await press(page.querySelector('.pool [data-thing="oslo"]')!);
    await press(page.querySelector('.aim')!);
    expect(chosen).toEqual([{ k1: { stockholm: 'sweden', oslo: 'norway' } }]);
  });

  it('does not move a fixed thing on a scale by press or keys', async () => {
    const design: Design = {
      rows: [
        [{ id: 'a1', blocks: [{ id: 's', block: 'scale', min: 1900, max: 2000 }] }],
        [{ id: 'a2', blocks: texts('Moon', 'Wall') }],
      ],
      asks: [{ id: 'k1', do: 'place', on: 's', blocks: ['moon', 'wall'] }],
    };
    await show(design, { k1: { moon: 1969 } }, { k1: ['moon'] });

    const moon = page.querySelector<HTMLButtonElement>('.placed')!;
    expect(moon.textContent).toContain('Already right');
    expect(moon.getAttribute('aria-disabled')).toBe('true');
    await press(moon);
    moon.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settle();
    expect(chosen).toEqual([]);
    expect(page.querySelector('.fine .step')).toBeNull();
    expect(page.querySelector('.held')!.textContent).toContain('Wall');
  });

  it('shows named marks as right on a map, and goes past them', async () => {
    useFakeCanvas();
    const design: Design = {
      rows: [
        [
          {
            id: 'a1',
            blocks: [
              {
                id: 'm',
                block: 'map',
                view: { west: -30, south: -30, east: 30, north: 30 },
                layers: ['borders'],
                marks: [{ area: 'AA' }, { area: 'VV' }],
              },
            ],
          },
        ],
      ],
      asks: [{ id: 'k1', do: 'name', blocks: ['m'] }],
    };
    await show(design, { k1: { AA: 'AA' } }, { k1: ['AA'] });
    const http = TestBed.inject(HttpTestingController);
    await vi.waitFor(() => http.expectOne('/api/info').flush({ message: 'x', mapVersion: 'v1' }));
    await vi.waitFor(() => http.expectOne('/api/map/v1/countries.json').flush(COUNTRIES));
    await vi.waitFor(() => http.expectOne('/api/map/v1/facts.json').flush({}));
    await vi.waitFor(async () => {
      await settle();
      expect(button('Next')).toBeDefined();
    });

    expect(words()).toContain('1 already right');
    // In the middle of the map lies the one that is fixed.
    page
      .querySelector('canvas')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(page.querySelector('app-suggest-field')).toBeNull();

    await press(button('Next'));
    const field = page.querySelector<HTMLInputElement>('app-suggest-field input')!;
    field.value = 'Tiny';
    field.dispatchEvent(new Event('input'));
    await settle();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    // The mark that was gone to is the one without a name.
    expect(chosen).toEqual([{ k1: { AA: 'AA', VV: 'VV' } }]);
  });
});
