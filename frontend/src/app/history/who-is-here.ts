import { Injector, computed } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable, filter, take } from 'rxjs';
import { AccountState, Accounts } from '../account/accounts';

/**
 * Who is here, asked now: what the app held before may be somebody else's. An answer that is already
 * on its way counts.
 */
export function whoIsHere(accounts: Accounts, injector: Injector): Observable<AccountState> {
  accounts.refresh();
  const answer = computed(() => (accounts.loading() ? null : accounts.state()));
  return toObservable(answer, { injector }).pipe(
    filter((state) => state !== null),
    take(1),
  );
}
