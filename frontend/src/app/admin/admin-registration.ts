import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AdminApi, Mode, Overview } from './admin-api';
import { AdminPanel } from './admin-panel';

const MODES: { mode: Mode; name: string; help: string; saved: string }[] = [
  {
    mode: 'open',
    name: 'admin.mode.open',
    help: 'admin.mode.openHelp',
    saved: 'admin.mode.savedOpen',
  },
  {
    mode: 'approval',
    name: 'admin.mode.approval',
    help: 'admin.mode.approvalHelp',
    saved: 'admin.mode.savedApproval',
  },
  {
    mode: 'closed',
    name: 'admin.mode.closed',
    help: 'admin.mode.closedHelp',
    saved: 'admin.mode.savedClosed',
  },
];

/** Who may register, and how many requests for an invite wait. */
@Component({
  selector: 'app-admin-registration',
  imports: [TranslatePipe],
  template: `
    <section class="card stack" aria-labelledby="registration">
      <h2 id="registration">{{ 'admin.registration' | translate }}</h2>
      <p class="strong">
        {{ 'admin.requestCount' | translate: { count: overview().requests } }}
      </p>
      <fieldset class="stack tight">
        <legend>{{ 'admin.mode.legend' | translate }}</legend>
        @for (choice of modes; track choice.mode) {
          <label class="choice">
            <input
              type="radio"
              name="mode"
              [value]="choice.mode"
              [checked]="chosen() === choice.mode"
              (change)="chosen.set(choice.mode)"
              [attr.aria-describedby]="'help-' + choice.mode"
            />
            <span>
              <span class="strong">{{ choice.name | translate }}</span>
              @if (overview().registration === choice.mode) {
                <span class="now small">{{ 'admin.mode.now' | translate }}</span>
              }
              <span class="soft small help" [id]="'help-' + choice.mode">{{
                choice.help | translate
              }}</span>
            </span>
          </label>
        }
      </fieldset>
      <p class="soft small">
        {{ (overview().online ? 'admin.mode.online' : 'admin.mode.home') | translate }}
      </p>
      <button
        type="button"
        class="button primary"
        [attr.aria-disabled]="unchanged() || panel.busy()"
        (click)="save()"
      >
        {{ 'admin.mode.save' | translate }}
      </button>
    </section>
  `,
  styles: `
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    legend {
      padding: 0;
      margin-block-end: var(--space-2);
      font-weight: var(--font-weight-strong);
    }
    .choice {
      display: flex;
      gap: var(--space-3);
      align-items: flex-start;
      min-height: var(--size-target);
      padding: var(--space-3);
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-medium);
      cursor: pointer;
    }
    .choice input {
      flex: none;
      width: 1.5rem;
      height: 1.5rem;
      margin: 0;
      accent-color: var(--color-accent);
    }
    .help {
      display: block;
    }
    .now {
      margin-inline-start: var(--space-2);
      font-weight: var(--font-weight-strong);
    }
    button {
      align-self: flex-start;
    }
  `,
})
export class AdminRegistration {
  readonly overview = input.required<Overview>();

  private readonly api = inject(AdminApi);
  protected readonly panel = inject(AdminPanel);
  protected readonly modes = MODES;
  private readonly current = computed(() => this.overview().registration);
  /** What is picked, until the server's mode changes. */
  protected readonly chosen = linkedSignal(() => this.current());
  protected readonly unchanged = computed(() => this.chosen() === this.current());

  protected save(): void {
    if (this.unchanged() || this.panel.busy()) {
      return;
    }
    const mode = this.chosen();
    this.panel.begin();
    this.api.setMode(mode).subscribe({
      next: () => {
        this.panel.busy.set(false);
        this.panel.notice.set({ key: MODES.find((each) => each.mode === mode)!.saved });
        this.panel.load();
      },
      error: (error: unknown) => {
        this.panel.busy.set(false);
        this.panel.failed(error);
        // What the mode is now is for the server to say.
        this.panel.load();
      },
    });
  }
}
