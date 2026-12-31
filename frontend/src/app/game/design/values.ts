import { TypedRight } from './design';

/** The most characters that a typed answer may have. */
export const MAX_ANSWER = 100;

/** An answer as the server keeps it: NFC, trimmed, runs of spaces made one. */
function cleaned(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/**
 * A number as typed, with a comma or a point for the decimals; null if it is none. Where the
 * page's language groups thousands with commas, commas before groups of three are read so.
 */
export function numberOf(text: string, language: string): number | null {
  let plain = text.replace(/[\s\u00a0\u202f]/g, '').replace('−', '-');
  const group = new Intl.NumberFormat(language)
    .formatToParts(1000)
    .find((part) => part.type === 'group')?.value;
  if (group === ',' && /^-?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(plain)) {
    plain = plain.replaceAll(',', '');
  }
  plain = plain.replace(',', '.');
  const value = Number(plain);
  return /^-?\d+(\.\d{0,6})?$/.test(plain) && Math.abs(value) <= 1e12 ? value : null;
}

/** Whether others would read what was typed as another number: 8,849 or 8.849. */
export const couldBeMisread = (text: string) =>
  /^\D?[1-9]\d{0,2}([.,]\d{3})+$/.test(text.replace(/[\s\u00a0\u202f]/g, ''));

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
