import { Component, effect, inject, linkedSignal, untracked } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LoadError } from '../api/load-error';
import { Icon } from '../ui/icon';
import { AdminApi, MeTube } from './admin-api';
import { AdminPanel } from './admin-panel';

/** Whether users may fetch sound and video from links, and how MeTube is. */
@Component({
  selector: 'app-admin-metube',
  imports: [Icon, LoadError, TranslatePipe],
  template: `
    <section class="card stack tight" aria-labelledby="metube">
      <h2 id="metube">{{ 'admin.metube.title' | translate }}</h2>
      <p>{{ 'admin.metube.help' | translate }}</p>
      <p class="small soft">{{ 'admin.metube.terms' | translate }}</p>
      @if (shown(); as metube) {
        <label class="check">
          <input
            type="checkbox"
            role="switch"
            [checked]="metube.on"
            [attr.aria-disabled]="panel.busy()"
            (click)="turn($event, !metube.on)"
          />
          <span class="strong">{{ 'admin.metube.on' | translate }}</span>
        </label>
        @if (metube.version) {
          <p class="small row">
            <app-icon name="check" />{{
              'admin.metube.version' | translate: { version: metube.version }
            }}
          </p>
        } @else {
          <p class="banner">
            <app-icon name="alert" /><span>{{ 'admin.metube.silent' | translate }}</span>
          </p>
        }
        @if (metube.keepsFiles) {
          <p class="banner">
            <app-icon name="alert" /><span>{{ 'admin.metube.keepsFiles' | translate }}</span>
          </p>
        }
      }
      @if (metube.error(); as error) {
        <app-load-error role="alert" [error]="error" (retry)="metube.reload()" />
      } @else if (!shown()) {
        <p role="status">{{ 'admin.metube.loading' | translate }}</p>
      }
    </section>
  `,
  styleUrl: '../quizzes/studio/switch.css',
  styles: `
    .check {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-height: var(--size-target);
    }
  `,
})
export class AdminMetube {
  private readonly api = inject(AdminApi);
  protected readonly panel = inject(AdminPanel);
  /** Asked anew when the lists are. */
  protected readonly metube = this.api.metube(() => this.panel.refreshed());
  /** What was last heard stays while it is asked anew. */
  protected readonly shown = linkedSignal<MeTube | undefined, MeTube | undefined>({
    source: () => (this.metube.hasValue() ? this.metube.value() : undefined),
    computation: (heard, previous) => heard ?? previous?.value,
  });

  constructor() {
    // As the other lists: a refusal that changes what the page is says so, not this box.
    effect(() => {
      const error = this.metube.error();
      if (error) {
        untracked(() => this.panel.left(error));
      }
    });
  }

  protected turn(event: Event, on: boolean): void {
    // The switch moves when the server has said so.
    event.preventDefault();
    if (this.panel.busy()) {
      return;
    }
    this.panel.begin();
    this.api.setMetube(on).subscribe({
      next: () => {
        this.panel.busy.set(false);
        this.panel.notice.set({ key: on ? 'admin.metube.savedOn' : 'admin.metube.savedOff' });
        this.metube.reload();
      },
      error: (error: unknown) => {
        this.panel.busy.set(false);
        this.panel.failed(error);
        this.metube.reload();
      },
    });
  }
}
