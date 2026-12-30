import { Block } from '../game-state';

/** The `media` content block: an uploaded file, see "Media" in docs/architecture.md. */

export type MediaKind = 'image' | 'sound' | 'video';

const KINDS: Record<string, MediaKind> = {
  jpg: 'image',
  mp3: 'sound',
  m4a: 'sound',
  mp4: 'video',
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

export interface MediaFile {
  file: string;
  /** Of an image, so that its room is there before it is. */
  width?: number;
  height?: number;
}

/** The file of a `media` block, or null if it names none. */
export function mediaOf(block: Block): MediaFile | null {
  const { file, width, height } = block;
  if (typeof file !== 'string' || !file) {
    return null;
  }
  return {
    file,
    width: typeof width === 'number' ? width : undefined,
    height: typeof height === 'number' ? height : undefined,
  };
}
