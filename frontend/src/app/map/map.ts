/** The map's values, as in a design: see "Map" in docs/contracts/studio.md. All in degrees. */

/** What is shown. */
export interface View {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface Pin {
  lat: number;
  lon: number;
}

/** A country (`SE`, `X~IOA`) or a region (`SE-M`): a region's id has a dash, after its country's. */
export interface AreaTarget {
  area: string;
}

export interface PlaceTarget extends Pin {
  /** Left out of marks until the question is closed. */
  name?: string;
  /** Of what is right, in km: all points within `full`, none from `none`. */
  full?: number;
  none?: number;
  /** The id in the map's places, which a mark that is named has. */
  place?: string;
}

export type Target = AreaTarget | PlaceTarget;

/** A mark's id, as an answer names it: the area's, or the place's. */
export const markId = (mark: Target): string =>
  'area' in mark ? mark.area : (mark.place ?? `${mark.lat},${mark.lon}`);

/** How a mark that is named, or was to be, is drawn. */
export interface MarkLook {
  state: 'open' | 'chosen' | 'named' | 'right' | 'wrong' | 'missed' | 'often' | 'some' | 'seldom';
  /** The id of the name that the player has chosen. */
  name?: string;
  /** How many knew it, on the big screen: written after its name. */
  count?: number;
}

/** What `app-map` draws: a map block, or the map's part of one. */
export interface MapBlock {
  view: View;
  /** A country with regions, which can then be drawn. */
  country?: string;
  layers: string[];
  marks?: Target[];
  /** The map is answered on: towns that give away a country or a region are never named. */
  asked?: boolean;
}

export interface Area {
  id: string;
  /** In the app's language. */
  name: string;
  /** Around its largest part and what lies near, not what is overseas. */
  box: View;
}

/**
 * What a search finds. It is more than a `Target`: take `area`, or `lat`, `lon` and `name`, to put
 * in a design, as the server refuses the rest.
 */
export type Found = Target & {
  name: string;
  box: View;
  /** The name of the country it lies in; null for a country. */
  within: string | null;
};
