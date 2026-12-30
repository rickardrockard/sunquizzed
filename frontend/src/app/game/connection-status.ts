import { Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { GameSession } from './game-session';

/**
 * Says when the live connection is away, and offers to try again where that is not done by itself.
 * The region stays, so that the message is announced.
 */
@Component({
  selector: 'app-connection-status',
  imports: [Icon, TranslatePipe],
  template: `
    <div #region role="status" tabindex="-1">
      @if (lost()) {
        @if (session.crowded()) {
          <div class="banner">
            <app-icon name="alert" />
            <div class="stack tight">
              <p>{{ 'errors.too_many_connections' | translate }}</p>
              <button type="button" class="button" (click)="retry()">
                {{ 'errors.retry' | translate }}
              </button>
            </div>
          </div>
        } @else {
          <p class="banner">
            <app-icon name="offline" />
            <span>
              <strong>{{ 'game.lost' | translate }}</strong> {{ detail() | translate }}
            </span>
          </p>
        }
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    /* Room for the words on a narrow screen with large text. */
    .banner {
      gap: min(var(--space-3), 3vw);
      padding-inline: min(var(--space-4), 4vw);
    }
    /* Takes no room, not even a gap, until there is something to say. */
    :host:has([role='status']:empty) {
      position: absolute;
    }
  `,
})
export class ConnectionStatus {
  readonly lost = input.required<boolean>();
  /** What it means for this page, as a translation key. */
  readonly detail = input.required<string>();

  protected readonly session = inject(GameSession);
  private readonly region = viewChild.required<ElementRef<HTMLElement>>('region');

  protected retry(): void {
    // The button goes: keep keyboard and screen reader users where it was.
    this.region().nativeElement.focus({ preventScroll: true });
    this.session.retry();
  }
}
