import { ScaleBlock } from './scale';

/** The measures of a scale: where a value lies, the values that can be chosen, and their names. */
export interface Ruler {
  words: boolean;
  growing: boolean;
  /** Drawn with `max` first. */
  falling: boolean;
  min: number;
  max: number;
  /** The values at the start and at the end of the line. */
  first: number;
  last: number;
  /** From 0 at `first` to 1 at `last`. */
  position(value: number): number;
  /** The nearest value that can be chosen at a position. */
  at(position: number): number;
  /** `steps` values along the line, towards `last` if above 0. */
  step(value: number, steps: number): number;
  /** The values that are marked, ends included, as they come on the line. None with words. */
  ticks: number[];
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** 1, 2, 5 or 10 times a power of ten, near `x`. */
function round(x: number): number {
  const power = 10 ** Math.floor(Math.log10(x));
  const m = x / power;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * power;
}

const decimals = (value: number) => (String(value).split('.')[1] ?? '').length;
const tidy = (value: number) => +value.toFixed(6);
/** With a growing scale, values have this many significant digits. */
const DIGITS = 3;

export function ruler(scale: ScaleBlock): Ruler {
  const words = scale.low !== undefined;
  const min = words ? 0 : (scale.min ?? 0);
  const max = words ? 1 : (scale.max ?? 100);
  const growing = !words && !scale.years && !!scale.growing && min > 0;
  const falling = !words && !!scale.falling;
  const flipped = (share: number) => (falling ? 1 - share : share);
  const width = max - min;
  const logs = growing ? Math.log(max / min) : 0;
  const places = Math.max(decimals(min), decimals(max));
  // Any year of a long time can be chosen.
  const unit = words
    ? 0.001
    : scale.years
      ? 1
      : places
        ? 10 ** -places
        : width <= 10
          ? round(width / 100)
          : width <= 2000
            ? 1
            : round(width / 1000);

  const position = (value: number) =>
    flipped(clamp(growing ? Math.log(value / min) / logs : (value - min) / width, 0, 1));
  const at = (where: number) => {
    const share = flipped(clamp(where, 0, 1));
    const value = growing
      ? +(min * Math.exp(share * logs)).toPrecision(DIGITS)
      : tidy(Math.round((min + share * width) / unit) * unit);
    return clamp(value, min, max);
  };
  const step = (value: number, along: number) => {
    const steps = falling ? -along : along;
    if (!growing) {
      return clamp(tidy(value + steps * (words ? 0.02 : unit)), min, max);
    }
    const size = 10 ** (Math.floor(Math.log10(value) + 1e-9) - (DIGITS - 1));
    return clamp(+(value + steps * size).toPrecision(DIGITS), min, max);
  };

  const marks: number[] = [];
  if (growing) {
    for (let power = Math.floor(Math.log10(min)); power <= Math.log10(max) + 1e-9; power++) {
      for (const m of logs < 12 ? [1, 2, 5] : [1]) {
        marks.push(tidy(m * 10 ** power));
      }
    }
  } else if (!words) {
    const gap = round(width / 5);
    for (let value = Math.ceil(min / gap) * gap; value <= max; value += gap) {
      marks.push(tidy(value));
    }
  }
  // Those close to an end would be written over it.
  const inner = marks.filter((value) => position(value) > 0.07 && position(value) < 0.93);
  return {
    words,
    growing,
    falling,
    min,
    max,
    first: falling ? max : min,
    last: falling ? min : max,
    position,
    at,
    step,
    ticks: words ? [] : falling ? [max, ...inner.reverse(), min] : [min, ...inner, max],
  };
}

/** Before Christ and after, by language. */
const ERAS: Record<string, [string, string]> = { sv: ['f.Kr.', 'e.Kr.'], en: ['BC', 'AD'] };

/**
 * A number as `language` writes it. Years and the like are not split into thousands. A year before
 * Christ says so, and with such years on the scale the others say that they are after.
 */
export function written(value: number, language: string, scale: ScaleBlock): string {
  const large = Math.max(Math.abs(scale.min ?? 0), Math.abs(scale.max ?? 0)) >= 10_000;
  const number = new Intl.NumberFormat(language, {
    useGrouping: large,
    maximumFractionDigits: 6,
  }).format(scale.years ? Math.abs(value) : value);
  if (!scale.years) {
    return number;
  }
  const [before, after] = ERAS[language] ?? ERAS['en'];
  const both = (scale.min ?? 0) < 0 && (scale.max ?? 0) > 0;
  const era = value < 0 ? before : value > 0 && both ? after : '';
  return era ? `${number}\u00a0${era}` : number;
}

/** With the unit, which never leaves the number's line. */
export function measured(value: number, language: string, scale: ScaleBlock): string {
  const number = written(value, language, scale);
  return scale.unit ? `${number}\u00a0${scale.unit}` : number;
}

/** How far a value is from the right one: in the unit, or with a growing scale in percent. */
export function distance(
  placed: number,
  right: number,
  language: string,
  scale: ScaleBlock,
): string {
  if (scale.growing) {
    const percent = 100 * (Math.max(placed / right, right / placed) - 1);
    return `${new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(percent)}\u00a0%`;
  }
  // Between two years there is only a number of years.
  return measured(tidy(Math.abs(placed - right)), language, { ...scale, years: false });
}

/** The place of each thing in the order of `values` on the line, from 1. Equal values share one. */
export function ranks(values: Record<string, number>, falling = false): Record<string, number> {
  const sorted = Object.values(values).sort((a, b) => (falling ? b - a : a - b));
  return Object.fromEntries(
    Object.entries(values).map(([id, value]) => [id, sorted.indexOf(value) + 1]),
  );
}

/**
 * Where to write labels that belong at `wanted`, in ascending order, so that they are `gap` apart
 * and within `from` and `to`, where there is room for all.
 */
export function spread(wanted: number[], gap: number, from: number, to: number): number[] {
  const out: number[] = [];
  for (const [index, at] of wanted.entries()) {
    out.push(Math.max(at, index ? out[index - 1] + gap : from));
  }
  for (let index = out.length - 1, limit = to; index >= 0; index--, limit = out[index + 1] - gap) {
    out[index] = Math.min(out[index], limit);
  }
  return out;
}

/**
 * Which numbers of an axis to write, where all do not fit beside each other: the first and the last
 * always, and between them as many as have room. Where not even those two fit, the last is `below`,
 * on a line of its own. `width` is the axis's, in ems of the numbers, or 0 where it is not known.
 */
export function fitting<T extends { at: number; text?: string }>(
  ticks: T[],
  width: number,
): (T & { below?: boolean })[] {
  if (!width || ticks.length < 2) {
    return ticks;
  }
  // A digit is at most this wide, and two numbers stand at least a space apart.
  const long = (tick: T) => 0.6 * (tick.text?.length ?? 0);
  const space = 0.5;
  const last = ticks[ticks.length - 1];
  let end = long(ticks[0]);
  const below = end + space + long(last) > width;
  const limit = below ? width - space : width - long(last) - space;
  const inner = ticks.slice(1, -1).filter((tick) => {
    const middle = (tick.at / 100) * width;
    const from = middle - long(tick) / 2;
    const to = middle + long(tick) / 2;
    if (from < end + space || to > limit) {
      return false;
    }
    end = to;
    return true;
  });
  return [ticks[0], ...inner, below ? { ...last, below } : last];
}
