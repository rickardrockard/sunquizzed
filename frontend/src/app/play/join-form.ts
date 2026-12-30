import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { filter, take } from 'rxjs';
import { AccountState, Accounts } from '../account/accounts';
import { LoginLink } from '../account/login-link';
import { Problem, fieldErrorKey, toProblem } from '../api/problem';
import { focusIsElsewhere } from '../focus';
import { GameApi } from '../game/game-api';
import { formatPin, isPin, typedPin } from '../game/game-state';
import { GameTokens } from '../game/game-tokens';
import { Icon } from '../ui/icon';
import { randomUuid } from '../uuid';
import { JoinDraft, LOGOUT_KEY, asStored } from './join-draft';

const MAX_NICKNAME = 20;
/** How long the page waits to hear who is here. Then the player goes on as a guest. */
export const ANSWER_LIMIT = 4000;
/** Only spaces, control and format characters, lone marks and fillers, as the server sees it. */
const INVISIBLE = /^[\s\p{Z}\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Mn}\p{Me}\u115F\u1160\u3164\uFFA0\u2800]*$/u;

export interface Joined {
  pin: string;
  token: string;
}

/** Why a field cannot be sent. */
interface Fault {
  kind: 'required' | 'pin' | 'too_long' | 'invisible' | 'rejected';
  max?: number;
}

/** What the server refused, shown at its field until that is changed. */
interface Rejected {
  field: 'pin' | 'nickname';
  value: string;
  key: string;
  params: Record<string, number>;
  /** Asking again can get another answer: a name that was taken may be free by now. */
  mayPass?: boolean;
}

/**
 * PIN and nickname, and the joining of the game with them. Without Signal Forms, which the rest of
 * the app uses: a player's phone would wait for the library for two fields.
 */
@Component({
  selector: 'app-join-form',
  imports: [Icon, LoginLink, TranslatePipe],
  template: `
    <form class="stack" novalidate (submit)="submit($event)">
      <div class="field">
        <label for="pin">{{ 'join.pin' | translate }}</label>
        <input
          #pinField
          class="input code"
          id="pin"
          inputmode="numeric"
          autocomplete="off"
          aria-required="true"
          [value]="model().pin"
          (input)="type('pin', pinField.value)"
          (blur)="leave('pin')"
          [attr.aria-invalid]="pinError() !== null"
          [attr.aria-describedby]="pinError() ? 'pin-error' : null"
        />
        @if (pinError(); as error) {
          <p class="field-error" role="alert" id="pin-error">
            <app-icon name="alert" /><span>{{ error.key | translate: error.params }}</span>
          </p>
        }
      </div>
      <div class="field">
        <label for="nickname">{{ 'join.nickname' | translate }}</label>
        <!-- No maxlength: it would silently cut off a pasted name. -->
        <input
          #nicknameField
          class="input"
          id="nickname"
          autocomplete="nickname"
          aria-required="true"
          enterkeyhint="go"
          [value]="model().nickname"
          (input)="type('nickname', nicknameField.value)"
          (blur)="leave('nickname')"
          [attr.aria-invalid]="nicknameError() !== null"
          [attr.aria-describedby]="
            nicknameError() ? 'nickname-error nickname-hint' : 'nickname-hint'
          "
        />
        @if (nicknameError(); as error) {
          <p class="field-error" role="alert" id="nickname-error">
            <app-icon name="alert" /><span>{{ error.key | translate: error.params }}</span>
          </p>
        }
        <p class="soft small" id="nickname-hint">{{ 'join.nicknameHint' | translate }}</p>
      </div>
      @if (problem(); as problem) {
        <div class="banner error" role="alert">
          <app-icon name="alert" />
          <div class="stack tight">
            <p>{{ problem.key | translate }}</p>
            @if (problem.outcomeUnknown) {
              <p>{{ 'join.again' | translate }}</p>
            }
          </div>
        </div>
      }
      @if (loginEnded()) {
        <!-- Where "Join" was: a second press meant for it hits text, and neither choice. -->
        <div #choice class="banner" role="alert" tabindex="-1">
          <app-icon name="alert" />
          <p>{{ 'join.loginEnded' | translate }}</p>
        </div>
        <a class="button primary wide big" [appLogin]="returnTo()" (leaving)="keepDraft()">
          {{ 'account.logIn' | translate }}
        </a>
        <button type="button" class="button wide big" (click)="joinAsGuest()">
          {{ 'join.asGuest' | translate }}
        </button>
      } @else {
        <!-- aria-disabled keeps the focus on the button while the request is under way. -->
        <!-- A press, or Enter in a field, which presses it too: before the form is checked. -->
        <button
          type="submit"
          class="button primary wide big"
          [attr.aria-disabled]="joining()"
          (click)="forgetRefusal()"
        >
          {{ 'join.submit' | translate }}<app-icon name="next" />
        </button>
      }
      <!-- Keeps its line, so that nothing below moves when it speaks. -->
      <p class="soft center progress" role="status">
        @if (joining()) {
          {{ 'join.joining' | translate }}
        }
      </p>
      <!-- Below the button: it comes when the server has answered, and moves nothing above. -->
      @let account = accounts.state();
      @if (!loginEnded()) {
        <div class="stack tight center">
          @switch (account.kind) {
            @case ('user') {
              <p class="soft">{{ 'account.loggedInAs' | translate: { name: account.username } }}</p>
            }
            @case ('lapsed') {
              <p>{{ 'join.lapsed' | translate }}</p>
              <a class="button wide" [appLogin]="returnTo()" (leaving)="keepDraft()">
                {{ 'account.logIn' | translate }}
              </a>
            }
            @case ('guest') {
              <p class="soft">{{ 'join.guest' | translate }}</p>
              <a class="button quiet" [appLogin]="returnTo()" (leaving)="keepDraft()">
                {{ 'account.logIn' | translate }}
              </a>
            }
          }
        </div>
      }
    </form>
  `,
  host: { '(window:storage)': 'forgetIfLoggedOut($event)' },
  styles: `
    .progress {
      min-height: 1lh;
    }
  `,
})
export class JoinForm {
  /** The PIN from the address, if any. */
  readonly pin = input('');
  readonly joined = output<Joined>();
  /** This browser is already in the game of this PIN: nothing is sent. */
  readonly alreadyIn = output<string>();

  private readonly tokens = inject(GameTokens);
  private readonly draft = inject(JoinDraft);
  protected readonly accounts = inject(Accounts);
  private readonly injector = inject(Injector);
  private readonly choice = viewChild<ElementRef<HTMLElement>>('choice');

  private readonly api = inject(GameApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly pinField = viewChild.required<ElementRef<HTMLInputElement>>('pinField');
  private readonly nicknameField =
    viewChild.required<ElementRef<HTMLInputElement>>('nicknameField');

  protected readonly joining = signal(false);
  /** The server did not know the account that the page showed: the player chooses what next. */
  protected readonly loginEnded = signal(false);
  /**
   * The account as it was when the player chose to be a guest. A newer answer ends the choice, so
   * that a page that shows someone as logged in joins as them.
   */
  private guestInsteadOf: AccountState | null = null;
  protected readonly problem = signal<Problem | null>(null);
  private readonly rejected = signal<Rejected | null>(null);
  private readonly submitted = signal(false);
  private readonly model = linkedSignal(() => ({
    pin: formatPin(this.pin()),
    nickname: this.draft.nickname(this.pin()),
  }));
  /** The server has taken too long to say who is here. */
  private readonly late = signal(false);
  /** Who is here is on its way: a name may yet be filled in, and a join waits. */
  private readonly awaiting = computed(() => this.accounts.loading() && !this.late());

  /** A nickname that the player has written in. */
  private readonly dirty = signal(false);
  /** The fields that have been left, or sent. */
  private readonly touched = signal({ pin: false, nickname: false });

  /** What is wrong with each field, shown or not. */
  private readonly faults = {
    pin: computed<Fault | null>(() => {
      const pin = typedPin(this.model().pin);
      if (!pin) {
        return { kind: 'required' };
      }
      return isPin(pin) ? this.refused('pin', pin) : { kind: 'pin' };
    }),
    nickname: computed<Fault | null>(() => {
      const nickname = asStored(this.model().nickname);
      if (!nickname) {
        // Not yet missing while it may still be filled in.
        return this.awaiting() && !this.dirty() ? null : { kind: 'required' };
      }
      if (nickname.length > MAX_NICKNAME) {
        return { kind: 'too_long', max: MAX_NICKNAME };
      }
      return INVISIBLE.test(nickname) ? { kind: 'invisible' } : this.refused('nickname', nickname);
    }),
  };

  /** This page, so that a login leads back to the game. */
  protected readonly returnTo = computed(() => {
    const pin = typedPin(this.model().pin);
    return isPin(pin) ? `/play/${pin}` : '/play';
  });

  constructor() {
    this.accounts.refresh();
    const limit = setTimeout(() => this.late.set(true), ANSWER_LIMIT);
    this.destroyRef.onDestroy(() => clearTimeout(limit));
    // Filled in once it is known who is here: the account's own nickname, or else the one last used
    // in this browser. Only into an empty field that nobody has typed in: a name that is shown is
    // changed by the user alone.
    effect(() => {
      const account = this.accounts.state();
      // Not from what was known before the server was asked: that user may have logged out.
      const loading = this.accounts.loading();
      if (loading && !this.late()) {
        return;
      }
      const own = !loading && account.kind === 'user' ? account.nickname : undefined;
      untracked(() => this.fill(own || this.draft.last()));
    });
  }

  private fill(nickname: string): void {
    if (nickname && !this.model().nickname && !this.dirty()) {
      this.model.update((model) => ({ ...model, nickname }));
    }
  }

  protected readonly pinError = computed(() => this.fault('pin'));
  protected readonly nicknameError = computed(() => this.fault('nickname'));

  protected type(field: Rejected['field'], value: string): void {
    if (field === 'nickname') {
      this.dirty.set(true);
    }
    this.model.update((model) => ({ ...model, [field]: value }));
  }

  protected leave(field: Rejected['field']): void {
    this.touched.update((touched) => ({ ...touched, [field]: true }));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.touched.set({ pin: true, nickname: true });
    if (this.faults.pin() || this.faults.nickname()) {
      this.submitted.set(true);
      this.focusFault();
    } else {
      this.join();
    }
  }

  /**
   * What the server said before is old news at the next press, also when a field is wrong. A
   * refusal that would only come again stays at its field: each wrong PIN sent counts against
   * everyone behind the same address.
   */
  protected forgetRefusal(): void {
    if (!this.joining()) {
      this.problem.set(null);
      if (this.rejected()?.mayPass) {
        this.rejected.set(null);
      }
    }
  }

  /** For the page that the login leads back to. */
  protected keepDraft(): void {
    const pin = typedPin(this.model().pin);
    // What was only filled in is left to whoever logs in: their account may have a nickname.
    const typed = this.dirty() || !!this.draft.nickname(pin);
    const nickname = typed ? this.model().nickname : '';
    const kept = this.draft.attempt(pin);
    const same = kept?.nickname === asStored(nickname);
    this.draft.keep(isPin(pin) ? pin : '', nickname, same ? kept!.joinId : undefined);
  }

  /** Another tab has logged out: what is typed here was someone else's. */
  protected forgetIfLoggedOut(event: StorageEvent): void {
    if (event.key === LOGOUT_KEY) {
      this.problem.set(null);
      this.model.update((model) => ({ ...model, nickname: '' }));
    }
  }

  protected joinAsGuest(): void {
    this.guestInsteadOf = this.accounts.state();
    this.loginEnded.set(false);
    this.host.nativeElement.querySelector('form')!.requestSubmit();
  }

  private refused(field: Rejected['field'], value: string): Fault | null {
    const rejected = this.rejected();
    return rejected?.field === field && rejected.value === value ? { kind: 'rejected' } : null;
  }

  /** What to say at a field: nothing until it was sent, or left with something in it. */
  private fault(name: Rejected['field']) {
    const error = this.faults[name]();
    if (!error || !(this.submitted() || (this.touched()[name] && this.model()[name] !== ''))) {
      return null;
    }
    if (error.kind === 'rejected') {
      const { key, params } = this.rejected()!;
      return { key, params };
    }
    return {
      key:
        error.kind === 'pin'
          ? 'join.pinDigits'
          : error.kind === 'required'
            ? `join.${name}Missing`
            : error.kind === 'invisible'
              ? 'join.nicknameInvisible'
              : fieldErrorKey(error.kind),
      params: { ...error } as Record<string, unknown>,
    };
  }

  private join(): void {
    if (this.joining()) {
      return;
    }
    // Enter in a field while the choice is open: it is not made by that.
    if (this.loginEnded()) {
      this.choice()?.nativeElement.focus();
      return;
    }
    const pin = typedPin(this.model().pin);
    const typed = asStored(this.model().nickname);
    // Pressed before the server has said who is here: a player who has an account is to join as it.
    if (this.awaiting() && this.accounts.state() !== this.guestInsteadOf) {
      this.joining.set(true);
      toObservable(this.awaiting, { injector: this.injector })
        .pipe(
          filter((awaiting) => !awaiting),
          take(1),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(() => {
          this.joining.set(false);
          const account = this.accounts.state();
          // As when the server refuses it: the player is never made a guest unasked.
          if (!this.accounts.loading() && account.kind === 'lapsed') {
            this.askWhatNext();
            return;
          }
          const own = account.kind === 'user' ? account.nickname : undefined;
          this.fill(own || this.draft.last());
          const nickname = typed || asStored(this.model().nickname);
          if (nickname) {
            this.send(pin, nickname);
          } else {
            this.submitted.set(true);
            this.focusFault();
          }
        });
      return;
    }
    this.send(pin, typed);
  }

  private send(pin: string, nickname: string): void {
    // Joining again would make a second player and lose the first one's token.
    if (this.tokens.get('player', pin)) {
      this.draft.keep(pin, nickname);
      this.alreadyIn.emit(pin);
      return;
    }
    // The id of the last attempt, sent again if the same name is tried for the same game, also
    // after a reload or a login: should the answer have been lost, the server then gives the same
    // player and not a second one.
    const kept = this.draft.attempt(pin);
    const joinId = kept?.nickname === nickname ? kept.joinId : randomUuid();
    this.draft.keep(pin, nickname, joinId);
    this.joining.set(true);
    this.rejected.set(null);
    const account = this.accounts.state();
    // Also while the server is being asked again: it knows who is here, and refuses if nobody is.
    const asAccount = account.kind === 'user' && account !== this.guestInsteadOf;
    this.api
      .join(pin, joinId, nickname, asAccount)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (token) => {
          this.joining.set(false);
          this.draft.joined(nickname);
          this.joined.emit({ pin, token });
        },
        error: (error: unknown) => {
          this.joining.set(false);
          this.fail(toProblem(error), pin, nickname);
        },
      });
  }

  private fail(problem: Problem, pin: string, nickname: string): void {
    const fault = problem.fields.find((field) => field.pointer === '/nickname');
    if (problem.code === 'login_required') {
      this.askWhatNext();
      this.accounts.refresh();
      return;
    }
    if (problem.code === 'game_not_found') {
      this.rejected.set({ field: 'pin', value: pin, key: problem.key, params: {} });
    } else if (problem.code === 'nickname_taken') {
      this.rejected.set({
        field: 'nickname',
        value: nickname,
        key: problem.key,
        params: {},
        mayPass: true,
      });
    } else if (fault) {
      const key = fault.kind === 'invalid' ? 'join.nicknameInvalid' : fieldErrorKey(fault.kind);
      this.rejected.set({ field: 'nickname', value: nickname, key, params: fault.params });
    } else {
      // The next attempt is as someone new.
      if (problem.code === 'player_removed') {
        this.draft.keep(pin, nickname);
      }
      this.problem.set(problem);
      return;
    }
    this.submitted.set(true);
    if (!focusIsElsewhere(this.host.nativeElement)) {
      this.focusFault();
    }
  }

  /** The login has ended: the player chooses between logging in and being a guest. */
  private askWhatNext(): void {
    this.loginEnded.set(true);
    afterNextRender(
      () => {
        if (!focusIsElsewhere(this.host.nativeElement)) {
          this.choice()?.nativeElement.focus();
        }
      },
      { injector: this.injector },
    );
  }

  private focusFault(): void {
    const field = this.faults.pin() ? this.pinField() : this.nicknameField();
    field.nativeElement.focus();
  }
}
