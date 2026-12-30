import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';

/** Whether this browser can register: by `open`, or the server's code for no. */
export type Registration = 'open' | 'invite_needed' | 'registration_closed';

/**
 * What `GET /api/registration` last said; null while it has not. What was said stays while it is
 * asked again, and when that fails. Call it where a component is created.
 */
export function injectRegistration() {
  const http = inject(HttpClient);
  const state = signal<Registration | null>(null);
  let asked: Subscription | null = null;
  inject(DestroyRef).onDestroy(() => asked?.unsubscribe());
  return {
    state: state.asReadonly(),
    ask(): void {
      asked?.unsubscribe();
      asked = http.get('/api/registration', { timeout: REQUEST_TIMEOUT }).subscribe({
        next: () => state.set('open'),
        error: (error: unknown) => {
          const code = error instanceof HttpErrorResponse ? error.error?.code : undefined;
          if (code === 'invite_needed' || code === 'registration_closed') {
            state.set(code);
          }
        },
      });
    },
  };
}
