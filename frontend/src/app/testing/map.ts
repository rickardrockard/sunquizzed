import { vi } from 'vitest';
import { Topology } from '../map/shapes';

/** A square with the corners given, in degrees, as the map's files hold an area. */
export function square(id: string, name: string | null, west: number, south: number, side: number) {
  return {
    ring: [
      [west, south],
      [side, 0],
      [0, side],
      [-side, 0],
      [0, -side],
    ] as [number, number][],
    geometry: (arc: number) => ({
      type: 'Polygon',
      id,
      arcs: [[arc]],
      properties: {
        sv: name as string,
        en: name as string,
        at: [west + side / 2, south + side / 2] as [number, number],
        rank: 1,
      },
    }),
  };
}

export function topology(...squares: ReturnType<typeof square>[]): Topology {
  return {
    transform: { scale: [1, 1], translate: [0, 0] },
    // Each arc is its first point, and then the steps to the next ones.
    arcs: squares.map(({ ring }) => ring),
    objects: { areas: { geometries: squares.map(({ geometry }, i) => geometry(i)) } },
  };
}

/** A large country around the middle of the world, and a very small one. */
export const COUNTRIES = topology(
  square('AA', 'Large', -20, -20, 40),
  square('VV', 'Tiny', 30, 0, 0.02),
);

/** A canvas that draws nowhere, and a map of 360 by 300 pixels. */
export function useFakeCanvas(): void {
  const context = new Proxy({ measureText: () => ({ width: 10 }) } as Record<string, unknown>, {
    get: (target, key) => (key in target ? target[key as string] : () => undefined),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.stubGlobal(
    'Path2D',
    class {
      moveTo = vi.fn();
      lineTo = vi.fn();
      closePath = vi.fn();
    },
  );
  // Flights are not waited for.
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
}
