import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Location } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { Accounts } from '../account/accounts';
import { LoginLink } from '../account/login-link';
import { LoadError } from '../api/load-error';
import { REQUEST_TIMEOUT } from '../api/problem';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { useInviteTexts } from './texts';

/** What the server says of the link. */
type Invite =
  | { kind: 'checking' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'invalid' }
  | { kind: 'valid'; email?: string };

/**
 * `/invite#<token>`, the link of an invite. The token goes into the `POST` and nowhere else: it is
 * taken out of the address once read, and kept in the state of this history entry, so that the page
 * still works when reloaded or returned to.
 */
@Component({
  selector: 'app-invite-page',
  imports: [Icon, LanguageChoice, LoadError, LoginLink, RouterLink, TranslatePipe],
  template: `
    <main class="hero">
      <div class="row spread">
        <span class="wordmark"><app-icon name="logo" />{{ 'app.title' | translate }}</span>
        <app-language-choice class="push-end" />
      </div>
      @let account = accounts.state();
      @let shown = view();
      <h1 #title tabindex="-1">{{ heading() | translate }}</h1>
      @switch (shown.kind) {
        @case ('checking') {
          <p class="soft" role="status">{{ 'invite.checking' | translate }}</p>
        }
        @case ('failed') {
          <app-load-error [error]="shown.error" (retry)="retry()" />
        }
        @case ('invalid') {
          <p>{{ 'invite.invalidText' | translate }}</p>
          @if (account.kind !== 'user') {
            <a class="button primary wide big" appLogin="/">{{ 'account.logIn' | translate }}</a>
          }
        }
        @case ('valid') {
          @if (account.kind === 'user') {
            <p>{{ 'invite.loggedIn' | translate: { name: account.username } }}</p>
          } @else {
            @if (shown.email) {
              <p class="address">{{ 'invite.saved' | translate: { email: shown.email } }}</p>
            }
            @if (account.kind === 'lapsed') {
              <!-- Also where a registration that was stopped halfway ends up. -->
              <p>{{ 'invite.lapsed' | translate }}</p>
              <a class="button primary wide big" appLogin="/">{{
                'invite.haveName' | translate
              }}</a>
            } @else {
              <a class="button primary wide big" appLogin="/" [register]="true">{{
                'invite.register' | translate
              }}</a>
              <a class="button wide" appLogin="/">{{ 'invite.haveName' | translate }}</a>
            }
            @if (accounts.google()) {
              <a class="button wide" appLogin="/" google="with">{{
                'invite.google' | translate
              }}</a>
            }
          }
          @if (account.kind !== 'guest') {
            <button
              type="button"
              class="button wide"
              [attr.aria-disabled]="accounts.loggingOut()"
              (click)="logOut()"
            >
              {{ 'account.logOut' | translate }}
            </button>
          }
        }
      }
      @if (accounts.logoutProblem(); as problem) {
        <div class="banner error" role="alert">
          <app-icon name="alert" />
          <div class="stack tight">
            <p>{{ 'account.logoutFailed' | translate }}</p>
            <p>{{ problem.key | translate }}</p>
          </div>
        </div>
      }
      @if (shown.kind !== 'checking') {
        <a class="button quiet wide" routerLink="/">{{ 'notFound.home' | translate }}</a>
      }
    </main>
  `,
  styles: `
    /* An address is one long word. */
    .address {
      overflow-wrap: anywhere;
    }
  `,
  host: {
    '(window:online)': 'look()',
    '(window:focus)': 'look()',
    '(document:visibilitychange)': 'look()',
  },
})
export class InvitePage {
  protected readonly accounts = inject(Accounts);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);

  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  /** Whether the logout under way was asked for on this page. */
  private pressed = false;
  private token: string | null = null;
  private readonly invite = signal<Invite>({ kind: 'checking' });
  private asked: Subscription | null = null;

  /** A valid link says nothing until it is known who is here: that decides what can be done. */
  protected readonly view = computed<Invite>(() => {
    const invite = this.invite();
    const account = this.accounts.state();
    if (invite.kind !== 'valid') {
      return invite;
    }
    if (account.kind === 'unknown') {
      return { kind: 'checking' };
    }
    return account.kind === 'failed' ? { kind: 'failed', error: account.error } : invite;
  });
  protected readonly heading = computed(() => {
    const kind = this.view().kind;
    if (kind === 'valid') {
      return 'invite.validTitle';
    }
    return kind === 'invalid' ? 'invite.invalidTitle' : 'titles.invite';
  });

  constructor() {
    useInviteTexts();
    this.accounts.forgetLogout();
    this.accounts.refresh();
    const location = inject(Location);
    this.route.fragment.pipe(takeUntilDestroyed()).subscribe((fragment) => {
      if (fragment) {
        this.token = fragment;
        this.forgetAddress(fragment);
      } else if (this.token !== null) {
        return;
      } else {
        this.token = (location.getState() as { invite?: string } | null)?.invite ?? null;
      }
      this.invite.set({ kind: 'checking' });
      this.check();
    });
    // A logout may take with it what the server remembers of the invite.
    effect(() => {
      if (this.accounts.loggedOut()) {
        // The button that was pressed is gone.
        if (this.pressed) {
          this.pressed = false;
          this.title().nativeElement.focus({ preventScroll: true });
        }
        untracked(() => this.check());
      }
    });
    inject(DestroyRef).onDestroy(() => this.asked?.unsubscribe());
  }

  /**
   * Back in view, or online again. The server remembers the invite for a few hours only, and a login
   * in another tab makes it forget, so it is told again.
   */
  protected look(): void {
    if (document.visibilityState === 'visible') {
      this.accounts.refresh();
      this.check();
    }
  }

  protected retry(): void {
    if (this.accounts.state().kind === 'failed') {
      this.accounts.refresh();
    }
    if (this.invite().kind === 'failed') {
      this.invite.set({ kind: 'checking' });
      this.check();
    }
  }

  protected logOut(): void {
    this.pressed = true;
    this.accounts.logOut();
  }

  private forgetAddress(token: string): void {
    // Once the navigation that brought the token here has written the address.
    afterNextRender(
      () =>
        void this.router.navigate([], {
          relativeTo: this.route,
          replaceUrl: true,
          state: { invite: token },
        }),
      { injector: this.injector },
    );
  }

  private check(): void {
    if (this.token === null) {
      this.invite.set({ kind: 'invalid' });
      return;
    }
    this.asked?.unsubscribe();
    this.asked = this.http
      .post<{ email?: string }>('/api/invite', { token: this.token }, { timeout: REQUEST_TIMEOUT })
      .subscribe({
        next: ({ email }) => this.invite.set({ kind: 'valid', email }),
        error: (error: unknown) => {
          // Not found, or a token that is too long or otherwise not one.
          if (error instanceof HttpErrorResponse && [400, 404].includes(error.status)) {
            this.invite.set({ kind: 'invalid' });
          } else if (this.invite().kind === 'checking') {
            // Asked again about a link that was fine, a failure changes nothing.
            this.invite.set({ kind: 'failed', error });
          }
        },
      });
  }
}
