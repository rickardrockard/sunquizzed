import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LoadError } from '../api/load-error';
import { formatBytes } from '../quizzes/media/media-api';
import { useQuizTexts } from '../quizzes/texts';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { AdminApi, adminProblem } from './admin-api';
import { AdminInvites } from './admin-invites';
import { AdminLive } from './admin-live';
import { AdminLogin } from './admin-login';
import { AdminMetube } from './admin-metube';
import { AdminPanel } from './admin-panel';
import { AdminRegistration } from './admin-registration';
import { AdminTypes } from './admin-types';
import { AdminUsers } from './admin-users';
import { useAdminTexts } from './texts';

/**
 * `/admin`: the administrator's login, the mode of registration the invites and the users. A user who
 * is administrator comes here from the account page, without that login.
 */
@Component({
  selector: 'app-admin-page',
  imports: [
    AdminInvites,
    AdminLive,
    AdminLogin,
    AdminMetube,
    AdminRegistration,
    AdminTypes,
    AdminUsers,
    Icon,
    LoadError,
    RouterLink,
    Shell,
    TranslatePipe,
  ],
  providers: [AdminPanel],
  template: `
    <app-shell>
      <a shellTop class="wordmark" routerLink="/">
        <app-icon name="logo" />{{ 'app.title' | translate }}
      </a>
      <ng-container shellStatus>
        @if (panel.view().kind === 'loading') {
          <span>{{ 'admin.loading' | translate }}</span>
        } @else if (panel.notice(); as notice) {
          @if (!panel.busy()) {
            <app-icon name="check" />
          }
          <span>{{ notice.key | translate: notice.params }}</span>
        }
      </ng-container>

      <!-- In the bar at the bottom: seen wherever the page is, and it moves nothing above it. -->
      @if (panel.problem(); as lines) {
        <div shellFoot class="banner error" role="alert">
          <app-icon name="alert" />
          <div class="stack tight">
            @for (line of lines; track line.key) {
              <p>{{ line.key | translate: line.params }}</p>
            }
          </div>
        </div>
      } @else if (panel.stale(); as stale) {
        <div shellFoot class="banner error" role="alert">
          <app-icon name="offline" />
          <div class="stack tight">
            <p>{{ 'admin.stale' | translate }}</p>
            <p>{{ stale.key | translate }}</p>
          </div>
        </div>
      }

      <!-- Not in the bar at the top, where it would take a second row on a phone. -->
      <div class="row spread">
        <h1 tabindex="-1">{{ 'admin.title' | translate }}</h1>
        <!-- One in by the own login is logged out with that, not here. -->
        @if (overview() && !overview()!.ownLogin) {
          <button
            type="button"
            class="button"
            [attr.aria-disabled]="panel.busy()"
            (click)="logOut()"
          >
            {{ 'admin.logOut' | translate }}
          </button>
        }
      </div>

      @let view = panel.view();
      @switch (view.kind) {
        @case ('none') {
          <div class="banner">
            <app-icon name="alert" />
            <p>{{ 'admin.none' | translate }}</p>
          </div>
        }
        @case ('failed') {
          <app-load-error role="alert" [error]="view.error" (retry)="panel.load()" />
        }
        @case ('login') {
          <app-admin-login [ended]="view.ended" />
        }
      }
      <!-- Not inside the switch: a newer overview must not make these anew. -->
      @if (overview(); as overview) {
        <app-admin-registration [overview]="overview" />
        @if (overview.metube) {
          <app-admin-metube />
        }
        <app-admin-live />
        <section class="card stack tight" aria-labelledby="storage">
          <h2 id="storage">{{ 'admin.user.files' | translate }}</h2>
          <p>
            {{ 'files.used' | translate: { used: size(overview.used), max: size(overview.max) } }}
          </p>
        </section>
        <button
          type="button"
          class="button refresh"
          [attr.aria-disabled]="panel.busy()"
          (click)="refresh()"
        >
          {{ 'admin.refresh' | translate }}
        </button>
        <app-admin-invites />
        <app-admin-users />
        <app-admin-types />
      }
    </app-shell>
  `,
  styles: `
    .refresh {
      align-self: flex-start;
    }
  `,
  host: {
    '(window:online)': 'recover()',
    // Others register meanwhile, and the login may have ended, also in another tab.
    '(window:focus)': 'look()',
    '(document:visibilitychange)': 'look()',
  },
})
export class AdminPage {
  private readonly api = inject(AdminApi);
  protected readonly panel = inject(AdminPanel);
  protected readonly overview = computed(() => {
    const view = this.panel.view();
    return view.kind === 'in' ? view.overview : null;
  });

  private readonly language = inject(TranslateService).currentLang;

  protected size(bytes: number): string {
    return formatBytes(bytes, this.language() ?? 'en');
  }

  constructor() {
    useAdminTexts();
    useQuizTexts();
    this.panel.load();
  }

  protected recover(): void {
    if (this.panel.view().kind === 'failed' || this.panel.stale()) {
      this.panel.load();
    }
  }

  protected look(): void {
    const { kind } = this.panel.view();
    if (document.visibilityState === 'visible' && (kind === 'in' || kind === 'failed')) {
      this.panel.load();
    }
  }

  /** Makes the lists anew, which otherwise keep what has been dealt with in its place. */
  protected refresh(): void {
    if (this.panel.busy()) {
      return;
    }
    this.panel.notice.set(null);
    this.panel.problem.set(null);
    this.panel.load();
    this.panel.refreshed.update((times) => times + 1);
  }

  protected logOut(): void {
    if (this.panel.busy()) {
      return;
    }
    this.panel.begin();
    this.api.logOut().subscribe({
      next: () => {
        this.panel.loggedOut();
        this.panel.notice.set({ key: 'admin.loggedOut' });
      },
      error: (error: unknown) => {
        if (adminProblem(error).outcomeUnknown) {
          this.askAfterLogOut(error);
        } else {
          this.panel.busy.set(false);
          this.panel.failed(error, { key: 'admin.errors.logOut' });
        }
      },
    });
  }

  /** The answer to the logout was lost: whether it was done is for the server to say. */
  private askAfterLogOut(lost: unknown): void {
    const { key } = adminProblem(lost);
    this.api.overview().subscribe({
      next: () => {
        this.panel.busy.set(false);
        this.panel.problem.set([{ key: 'admin.errors.logOut' }, { key }]);
      },
      error: (error: unknown) => {
        if (adminProblem(error).code === 'admin_login_required') {
          this.panel.loggedOut();
          this.panel.notice.set({ key: 'admin.loggedOut' });
          return;
        }
        this.panel.busy.set(false);
        this.panel.problem.set([{ key }, { key: 'admin.errors.unknownOutcome' }]);
      },
    });
  }
}
