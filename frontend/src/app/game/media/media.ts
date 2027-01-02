/** An uploaded file, see "Media" in docs/architecture.md. */

export type MediaKind = 'image' | 'sound' | 'video' | 'flag';

const KINDS: Record<string, MediaKind> = {
  jpg: 'image',
  mp3: 'sound',
  m4a: 'sound',
  mp4: 'video',
  // Only the flags that come with the app end so.
  webp: 'flag',
};

/** What a file is, which its extension tells; null for one that this app does not know. */
export function mediaKind(file: string): MediaKind | null {
  const extension = file.slice(file.lastIndexOf('.') + 1);
  return Object.hasOwn(KINDS, extension) ? KINDS[extension] : null;
}

/** Where a file is read. Whoever knows its name may read it. */
export function mediaUrl(file: string): string {
  return `/media/${encodeURIComponent(file)}`;
}

/** Whether a block holds a flag. One that is hidden says neither, and needs not. */
export const isFlag = ({ kind, file }: { kind?: string; file?: string }) =>
  kind === 'flag' || mediaKind(file ?? '') === 'flag';

/** A country's name by its code, as the server gives it once a question is closed. */
export function countryName(country: string, language: string): string {
  return new Intl.DisplayNames([language], { type: 'region' }).of(country) ?? country;
}
