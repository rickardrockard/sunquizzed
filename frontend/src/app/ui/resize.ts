import { DOCUMENT, DestroyRef, inject } from '@angular/core';

/**
 * Calls `changed` when an element given to the returned function changes size, also with the
 * window or the size of the text. Without the browser's help, nothing is watched.
 */
export function sizeWatcher(changed: () => void): (...elements: Element[]) => void {
  const window = inject(DOCUMENT).defaultView as (Window & typeof globalThis) | null;
  const observer = window?.ResizeObserver ? new window.ResizeObserver(changed) : null;
  inject(DestroyRef, { optional: true })?.onDestroy(() => observer?.disconnect());
  return (...elements) => elements.forEach((element) => observer?.observe(element));
}
