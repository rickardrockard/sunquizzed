import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { provideTranslations } from '../i18n/provide-translations';
import { COUNTRIES, square, topology, useFakeCanvas } from '../testing/map';
import { Pin, View } from './map';
import { MapData } from './map-data';
import { MapView } from './map-view';
import { km } from './shapes';

const WORLD: View = { west: -180, south: -70, east: 180, north: 70 };

let fixture: ComponentFixture<MapView>;
let element: HTMLElement;
let http: HttpTestingController;
let pins: Pin[];

const canvas = () => element.querySelector('canvas')!;
const zoomButton = (name: string) =>
  element.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
const words = () => element.textContent!.replace(/\s+/g, ' ');

async function fetched(url: string): Promise<TestRequest> {
  return vi.waitFor(() => http.expectOne(url));
}

async function send(version = 'v1'): Promise<void> {
  (await fetched('/api/info')).flush({ mapVersion: version });
  (await fetched(`/api/map/${version}/countries.json`)).flush(COUNTRIES);
}

async function show(inputs: Record<string, unknown> = {}): Promise<void> {
  fixture = TestBed.createComponent(MapView);
  fixture.componentRef.setInput('map', { view: WORLD, layers: ['borders'] });
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  element = fixture.nativeElement;
  fixture.componentInstance.pressed.subscribe((pin) => {
    pins.push(pin);
    fixture.componentRef.setInput('pin', pin);
  });
  await fixture.whenStable();
}

async function shown(inputs: Record<string, unknown> = {}): Promise<void> {
  await show(inputs);
  await send();
  await vi.waitFor(async () => {
    await fixture.whenStable();
    expect(words()).not.toContain('Getting the map');
  });
}

/** One finger down and up again. */
async function tap(x: number, y: number): Promise<void> {
  for (const type of ['pointerdown', 'pointerup']) {
    const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
    canvas().dispatchEvent(Object.assign(event, { pointerId: 1 }));
  }
  await fixture.whenStable();
}

async function key(key: string): Promise<void> {
  canvas().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  await fixture.whenStable();
}

beforeEach(() => {
  useFakeCanvas();
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslations()],
  });
  http = TestBed.inject(HttpTestingController);
  pins = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('app-map', () => {
  it('says that the map could not be fetched, and fetches it again on request', async () => {
    await show({ use: 'look' });
    expect(words()).toContain('Getting the map');
    (await fetched('/api/info')).flush({ mapVersion: 'v1' });
    (await fetched('/api/map/v1/countries.json')).flush('', { status: 500, statusText: 'Error' });
    await vi.waitFor(() => expect(words()).toContain('could not be fetched'));

    element.querySelector<HTMLButtonElement>('.state button')!.click();
    await send('v2');
    await vi.waitFor(() => expect(zoomButton('Closer')).toBeTruthy());
  });

  /** How far apart in km the middle of the map and its right edge are, by pressing both. */
  async function halfWidth(): Promise<number> {
    fixture.componentRef.setInput('use', 'press');
    await fixture.whenStable();
    await tap(180, 150);
    const middle = pins.at(-1)!;
    await tap(360, 150);
    return km(middle, pins.at(-1)!);
  }

  it('comes closer at each press while a finger covers a border, down to 5 km across', async () => {
    await shown({ use: 'pin' });
    // The tiny country's lower left corner is at 30 east on the equator: pressed again and again.
    await tap(210, 150);
    for (let press = 0; press < 8; press++) {
      await tap(180, 150);
    }
    expect(await halfWidth()).toBeCloseTo(2.5, 0);
  });

  it('places the pin with arrows and Enter, and sends nothing when only looked at', async () => {
    await shown({ use: 'pin' });
    await key('ArrowRight');
    const first = pins.at(-1)!;
    await key('ArrowRight');
    expect(pins.at(-1)!.lon).toBeGreaterThan(first.lon);
    await key('Enter');
    expect(pins).toHaveLength(3);

    fixture.componentRef.setInput('use', 'look');
    await fixture.whenStable();
    await key('Enter');
    await tap(100, 100);
    expect(pins).toHaveLength(3);
  });

  it('names what is right, with how far away the pin is', async () => {
    await shown({
      use: 'look',
      right: { lat: 0, lon: 0, name: 'Null Island', full: 50, none: 100 },
      pin: { lat: 0, lon: 1 },
    });
    expect(words()).toContain('Right answer: Null Island');
    expect(words()).toContain('Your pin is 110 km away.');
  });

  it('names a right area, and says how many were right', async () => {
    await shown({
      right: { area: 'VV' },
      others: [
        { lat: 0.01, lon: 30.01, share: 1 },
        { lat: 5, lon: 5, share: 0 },
      ],
    });
    await vi.waitFor(() => expect(words()).toContain('Right answer: Tiny'));
    expect(words()).toContain('1 of 2 were right');
  });
});

describe('the map’s data', () => {
  it('finds the area under a pin, with no margin, and searches by name', async () => {
    const data = TestBed.inject(MapData);
    const loaded = data.load();
    await send();
    await loaded;
    expect(data.areaAt({ lat: 0.01, lon: 30.01 })?.id).toBe('VV');
    expect(data.areaAt({ lat: 0.03, lon: 30.01 })).toBeNull();

    const found = data.search('lar');
    (await fetched('/api/map/v1/places.json')).flush([['Larnaca', 'Larnaca', 'AA', 1, 2, 50, 0]]);
    (await fetched('/api/map/v1/regions.json')).flush([['AA-X', null, null]]);
    expect((await found).map(({ name, within }) => [name, within])).toEqual([
      ['Large', null],
      ['Larnaca', 'Large'],
    ]);
  });
});

describe('a group of tiny islands', () => {
  it('is the country anywhere inside its line, also between the islands', async () => {
    const data = TestBed.inject(MapData);
    const loaded = data.load();
    const file = topology(square('AA', 'Large', -20, -20, 40), square('MV', 'Maldives', 70, 0, 6));
    file.objects['areas'].geometries[1].properties!.group = true;
    file.arcs.push([
      [72, 2],
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]);
    file.objects['islets'] = { geometries: [{ type: 'Polygon', id: 'MV', arcs: [[2]] }] };
    (await fetched('/api/info')).flush({ mapVersion: 'v1' });
    (await fetched('/api/map/v1/countries.json')).flush(file);
    await loaded;
    expect(data.areaAt({ lat: 5, lon: 75 })?.id).toBe('MV');
    expect(data.areas().map(({ id }) => id)).toEqual(['AA', 'MV']);
    expect(data.islets()).toHaveLength(1);
  });
});

describe('a map in a box of another size', () => {
  it('keeps what has been zoomed to, as when the phone is turned', async () => {
    let resized: () => void = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    await shown({ use: 'press' });
    const perDegree = async () => {
      await tap(100, 150);
      await tap(200, 150);
      return pins.at(-1)!.lon - pins.at(-2)!.lon;
    };
    zoomButton('Closer')!.click();
    zoomButton('Closer')!.click();
    const zoomed = await perDegree();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    resized();
    expect(await perDegree()).toBeCloseTo(zoomed, 5);
  });
});

describe('a file of regions that is not there', () => {
  const missing = { status: 404, statusText: 'Not Found' };
  const AA = topology(square('AA-X', 'North', -20, 0, 20), square('AA-Y', 'South', -20, -20, 20));

  async function load(): Promise<{ data: MapData; loaded: Promise<void> }> {
    const data = TestBed.inject(MapData);
    const loaded = data.load('AA');
    await send();
    (await fetched('/api/map/v1/regions/AA.json')).flush('', missing);
    return { data, loaded };
  }

  it('is fetched from the new version, after an upgrade', async () => {
    const { data, loaded } = await load();
    (await fetched('/api/info')).flush({ mapVersion: 'v2' });
    (await fetched('/api/map/v2/regions/AA.json')).flush(AA);
    await loaded;
    expect(data.regions('AA')).toHaveLength(2);
  });

  it('fails, and can be fetched again, when the country has regions', async () => {
    const { data, loaded } = await load();
    const failed = expect(loaded).rejects.toBeTruthy();
    (await fetched('/api/info')).flush({ mapVersion: 'v1' });
    (await fetched('/api/map/v1/regions.json')).flush([
      ['AA-X', 'Norr', 'North'],
      ['AA-Y', 'Syd', 'South'],
    ]);
    await failed;
    const again = data.load('AA');
    (await fetched('/api/info')).flush({ mapVersion: 'v1' });
    (await fetched('/api/map/v1/regions/AA.json')).flush(AA);
    await again;
    expect(data.regions('AA')).toHaveLength(2);
  });

  it('means no regions, for a country without them', async () => {
    const { data, loaded } = await load();
    (await fetched('/api/info')).flush({ mapVersion: 'v1' });
    (await fetched('/api/map/v1/regions.json')).flush([]);
    await loaded;
    expect(data.regions('AA')).toEqual([]);
  });
});

describe('a low map', () => {
  it('shows its view below the row of buttons, which would cover it', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(144);
    await shown({ use: 'press' });
    await tap(180, 56);
    expect(pins.at(-1)!.lat).toBeCloseTo(WORLD.north, 0);
  });
});

describe('a place that is named', () => {
  it('is written by its name in the player’s language, not by the mark’s', async () => {
    const written: string[] = [];
    const context = document.createElement('canvas').getContext('2d')!;
    context.fillText = (text: string) => written.push(text);
    await show({
      map: {
        view: WORLD,
        layers: [],
        marks: [{ lat: 0, lon: 0, name: 'Copenhagen', place: 'p1' }],
      },
      looks: { p1: { state: 'right' } },
    });
    await send();
    (await fetched('/api/map/v1/places.json')).flush([
      ['Köpenhamn', 'Köpenhamn', 'AA', 0, 0, 600, 1, 'p1'],
    ]);
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(written).toContain('✓ Köpenhamn');
    });
    expect(written).not.toContain('Copenhagen');
  });
});

it('picks a mark where it is drawn, not at its mirror image to the south', async () => {
  const picked: (string | null)[] = [];
  // At 1 pixel a degree, and 58 pixels above the middle of the map.
  await shown({
    map: { view: WORLD, layers: [], marks: [{ lat: 50, lon: 30, place: 'p1' }] },
    use: 'name',
  });
  fixture.componentInstance.picked.subscribe((id) => picked.push(id));
  await tap(210, 92);
  await tap(210, 208);
  expect(picked).toEqual(['p1', null]);
});
