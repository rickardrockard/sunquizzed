/** The pages of app-shell scroll inside the page, not the document. */

/** How far an arrow key scrolls. */
const LINE = 40;

/**
 * How far a key scrolls what it is aimed at, as a browser does for a document; null for a key that
 * does not scroll. Keys with Shift are left alone, since they select text, and so is all with Ctrl
 * but Home and End.
 */
export function keyDistance(event: KeyboardEvent, scroller: Element): number | null {
  if (
    event.defaultPrevented ||
    event.altKey ||
    event.metaKey ||
    (event.ctrlKey && event.key !== 'Home' && event.key !== 'End') ||
    (event.shiftKey && event.key !== ' ')
  ) {
    return null;
  }
  const page = scroller.clientHeight * 0.875;
  const by: Record<string, number> = {
    ArrowDown: LINE,
    ArrowUp: -LINE,
    PageDown: page,
    PageUp: -page,
    ' ': event.shiftKey ? -page : page,
    Home: -scroller.scrollHeight,
    End: scroller.scrollHeight,
  };
  return Object.hasOwn(by, event.key) ? by[event.key] : null;
}

/** What scrolls a shell: on a narrow or low screen the top bar goes with the content. */
export function scrollerOf(shell: Element): HTMLElement {
  const body = shell.querySelector<HTMLElement>('.body')!;
  return getComputedStyle(body).overflowY === 'auto'
    ? body
    : shell.querySelector<HTMLElement>('.content')!;
}

/**
 * Ask before something is waited for, then ask the result: whether the element was in sight and
 * still is, so that it may be brought back after the page has changed. The room it had when asked
 * counts, since what says "Saving…" takes some of it meanwhile. Not once the user has scrolled it
 * away.
 */
export function watchSight(element: Element | null): () => boolean {
  const shell = element?.closest('.shell');
  if (!element || !shell) {
    return () => false;
  }
  const { top, bottom } = scrollerOf(shell).getBoundingClientRect();
  const within = () => {
    const box = element.getBoundingClientRect();
    return box.top >= top - 1 && box.bottom <= bottom + 1;
  };
  const was = within();
  return () => was && within();
}
