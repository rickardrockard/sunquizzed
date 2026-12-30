/**
 * Says where the part of the window is that an on-screen keyboard leaves, now and as it changes.
 * Returns what stops it.
 */
export function followKeyboard(apply: (top: number, height: number) => void): () => void {
  const viewport = globalThis.visualViewport;
  if (!viewport) {
    return () => undefined;
  }
  const fit = () => {
    // Zoomed in, the visible part is a matter of where the player looks, not of a keyboard.
    if (viewport.scale <= 1.01) {
      apply(viewport.offsetTop, viewport.height);
    }
  };
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  fit();
  return () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
  };
}

/** Lays an element over what the keyboard leaves, while `open`. Returns what ends it. */
export function sheet(element: HTMLElement): () => void {
  element.classList.add('d-sheet');
  const stop = followKeyboard((top, height) => {
    element.style.top = `${top}px`;
    element.style.height = `${height}px`;
  });
  return () => {
    stop();
    element.classList.remove('d-sheet');
    element.style.removeProperty('top');
    element.style.removeProperty('height');
  };
}
