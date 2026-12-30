import { DestroyRef, Signal, computed, effect, inject, signal } from '@angular/core';

const TICK = 100;

/**
 * The milliseconds left until a deadline, 0 without one. Counted with `Date.now()`, which also
 * runs while a phone sleeps. Call from an injection context.
 */
export function millisLeft(deadline: Signal<number | null>): Signal<number> {
  const now = signal(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => clearInterval(timer);
  effect(() => {
    const end = deadline();
    stop();
    now.set(Date.now());
    if (end !== null) {
      timer = setInterval(() => {
        now.set(Date.now());
        if (now() >= end) {
          stop();
        }
      }, TICK);
    }
  });
  inject(DestroyRef).onDestroy(stop);
  return computed(() => Math.max(0, (deadline() ?? 0) - now()));
}
