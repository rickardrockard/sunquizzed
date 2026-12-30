import { cleaned } from '../blocks/free-text';
import { TypedRight } from './design';

/** A number as typed, with a comma or a point; null if it is none. */
export function numberOf(text: string): number | null {
  const plain = text
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(',', '.')
    .replace('−', '-');
  const value = Number(plain);
  return /^-?\d+(\.\d{0,6})?$/.test(plain) && Math.abs(value) <= 1e12 ? value : null;
}

export const formatNumber = (value: number, language: string, unit?: string) =>
  `${new Intl.NumberFormat(language, { maximumFractionDigits: 6 }).format(value)}${
    unit ? ` ${unit}` : ''
  }`;

/** How right a typed answer was, 0-1, as the server judges it. */
export function shareOf(answer: string | number, right: TypedRight): number {
  if (typeof answer === 'number') {
    const { value = 0, full = 0, none = 0 } = right;
    const off = Math.abs(answer - value);
    return off <= full ? 1 : off >= none ? 0 : (none - off) / (none - full);
  }
  if (right.items) {
    return right.items.includes(answer) ? 1 : 0;
  }
  const same = (text: string) => cleaned(text).toLowerCase();
  return right.texts?.some((text) => same(text) === same(answer)) ? 1 : 0;
}
