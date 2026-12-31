import { Component, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LiveConnection, PROXY_GUIDE } from '../game/live-connection';
import { Icon } from '../ui/icon';

/** A test of the WebSocket of live games, on the way from this browser to the app. */
@Component({
  selector: 'app-admin-live',
  imports: [Icon, TranslatePipe],
  template: `
    <section class="card stack tight" aria-labelledby="live">
      <h2 id="live">{{ 'admin.live.title' | translate }}</h2>
      <p>{{ 'admin.live.help' | translate }}</p>
      <button type="button" class="button" [attr.aria-disabled]="testing()" (click)="test()">
        {{ 'admin.live.test' | translate }}
      </button>
      <!-- Under the button, which what appears must not move. -->
      <div role="status">
        @if (testing()) {
          <p>{{ 'admin.live.testing' | translate }}</p>
        } @else if (works() === true) {
          <p class="banner good">
            <app-icon name="check" /><span>{{ 'admin.live.works' | translate }}</span>
          </p>
        } @else if (works() === false) {
          <div class="banner error">
            <app-icon name="alert" />
            <div class="stack tight">
              <p>
                <strong>{{ 'game.blocked' | translate }}</strong>
                {{ 'game.blockedHost' | translate }}
              </p>
              <a class="button" [href]="guide" target="_blank" rel="noopener noreferrer">
                {{ 'game.blockedGuide' | translate }}
              </a>
            </div>
          </div>
        }
      </div>
    </section>
  `,
  styles: `
    .button {
      align-self: start;
    }
  `,
})
export class AdminLive {
  private readonly live = inject(LiveConnection);
  protected readonly guide = PROXY_GUIDE;
  protected readonly testing = signal(false);
  /** Of the last test. */
  protected readonly works = signal<boolean | null>(null);

  protected async test(): Promise<void> {
    if (this.testing()) {
      return;
    }
    this.testing.set(true);
    this.works.set(await this.live.test());
    this.testing.set(false);
  }
}
