/** Times in a sound or video, as they are shown and written: `1:02.5`. */

/** The most a part's time may be, and the shortest a part may be, in seconds. */
export const LATEST = 14_400;
export const SHORTEST = 0.5;

/** Seconds, or null when the text is no time. A comma does as well as a point. */
export function parseTime(text: string): number | null {
  const match = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d{1,2})?)$/.exec(text.trim());
  if (!match) {
    return null;
  }
  const [, hours = '0', minutes = '0', seconds] = match;
  const value = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds.replace(',', '.'));
  return value <= LATEST ? Math.round(value * 100) / 100 : null;
}

export function formatTime(value: number, language: string): string {
  const hundredths = Math.round(value * 100);
  const minutes = Math.floor(hundredths / 6000);
  const seconds = (hundredths % 6000) / 100;
  const comma = new Intl.NumberFormat(language).format(1.5).charAt(1);
  const [whole, fraction] = String(seconds).split('.');
  return `${minutes}:${whole.padStart(2, '0')}${fraction ? comma + fraction : ''}`;
}
