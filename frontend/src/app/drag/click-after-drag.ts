/** How long after a drag a press is watched over. */
const WATCH = 1200;
/** How long a browser's own click is waited for. */
const CLICK = 80;
const SLOP = 8;

/**
 * Chromium drops the click of a press that comes soon after a drag by touch, wherever on the page:
 * then it is made here. Gives back what stops the watching.
 */
export function afterDrag(): () => void {
  let clicked = -Infinity;
  let from: { x: number; y: number; at: number } | null = null;
  const stop = new AbortController();
  const options = { capture: true, signal: stop.signal };
  document.addEventListener('click', () => (clicked = performance.now()), options);
  document.addEventListener(
    'pointerdown',
    (event) => (from = { x: event.clientX, y: event.clientY, at: performance.now() }),
    options,
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      const began = from;
      from = null;
      const far = began && Math.hypot(event.clientX - began.x, event.clientY - began.y) > SLOP;
      if (!began || far || event.pointerType !== 'touch') {
        return;
      }
      const button = (event.target as Element).closest('button');
      if (button) {
        setTimeout(() => {
          if (clicked < began.at && button.isConnected) {
            button.click();
          }
        }, CLICK);
      }
    },
    options,
  );
  const timer = setTimeout(() => stop.abort(), WATCH);
  return () => {
    clearTimeout(timer);
    stop.abort();
  };
}
