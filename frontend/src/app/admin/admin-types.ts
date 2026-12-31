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
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { LoadError } from '../api/load-error';
import { toProblem } from '../api/problem';
import { OrStored } from '../quizzes/or-stored';
import { RejectedTitle, TitleForm } from '../quizzes/title-form';
import { MAX_TYPE_NAME } from '../quizzes/quiz-api';
import { TypeParts } from '../quizzes/types/type-parts';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { AdminApi, AdminType } from './admin-api';
import { AdminPanel } from './admin-panel';
import { Confirm } from './confirm';

/**
 * Every question type: each can be hidden and shown again, and one made by a host renamed and
 * deleted. A row keeps its place and its size through hiding and renaming.
 */
@Component({
  selector: 'app-admin-types',
  imports: [Confirm, Dialog, Icon, LoadError, OrStored, TitleForm, TranslatePipe, TypeParts],
  template: `
    <h2 tabindex="-1">{{ 'types.title' | translate }}</h2>
    @if (error(); as error) {
      <app-load-error role="alert" [error]="error" (retry)="load()" />
    }
    @if (types() === null) {
      @if (!error()) {
        <p class="soft">{{ 'admin.types.loading' | translate }}</p>
      }
    } @else {
      <p class="soft small">{{ 'types.hideHelp' | translate }}</p>
      @for (group of groups(); track group.label) {
        <section class="stack tight" [attr.aria-labelledby]="group.label">
          <h3 [id]="group.label">{{ group.label | translate }}</h3>
          <ul class="stack tight">
            @for (type of group.types; track type.id) {
              @let key = 'questionType.' + type.id + '.name';
              @let name = key | translate | orStored: key : type.name;
              <li class="card stack tight" [attr.data-type]="type.id">
                <h4 class="verbatim">{{ name }}</h4>
                @if (type.maker && panel.names().get(type.maker); as maker) {
                  <p class="soft small">{{ 'admin.types.maker' | translate: { name: maker } }}</p>
                }
                <app-type-parts class="soft small" [type]="type" />

                @if (renaming() === type.id) {
                  <app-title-form
                    #renameForm
                    [inputId]="'name-' + type.id"
                    label="types.form.name"
                    submitLabel="quizzes.save"
                    [max]="maxName"
                    [(title)]="draft"
                    [busy]="panel.busy()"
                    [rejected]="rejected()"
                    (save)="rename(type, $event)"
                    (keydown.escape)="stopRenaming(type)"
                  >
                    <button type="button" class="button" (click)="stopRenaming(type)">
                      {{ 'quizzes.cancel' | translate }}
                    </button>
                  </app-title-form>
                } @else {
                  <div class="row">
                    @if (!type.builtIn) {
                      <button
                        type="button"
                        class="button rename"
                        [attr.aria-label]="'types.renameNamed' | translate: { name }"
                        [attr.aria-disabled]="panel.busy()"
                        (click)="startRenaming(type)"
                      >
                        <app-icon name="edit" />{{ 'quizzes.rename' | translate }}
                      </button>
                      <button
                        type="button"
                        class="button delete"
                        [attr.aria-label]="'types.deleteNamed' | translate: { name }"
                        [attr.aria-disabled]="panel.busy()"
                        (click)="askToDelete(type, name)"
                      >
                        <app-icon name="trash" />{{ 'types.delete' | translate }}
                      </button>
                    }
                    <!-- Last, so that its two texts move no other button. -->
                    <button
                      type="button"
                      class="button hide"
                      [attr.aria-label]="
                        (type.hidden ? 'types.showNamed' : 'types.hideNamed') | translate: { name }
                      "
                      [attr.aria-disabled]="panel.busy()"
                      (click)="setHidden(type, !type.hidden)"
                    >
                      {{ (type.hidden ? 'types.show' : 'types.hide') | translate }}
                    </button>
                  </div>
                }

                <!-- Its room is kept, so that hiding moves no row. -->
                <p class="tag small" [class.unseen]="!type.hidden">
                  <app-icon name="alert" />{{ 'types.hidden' | translate }}
                </p>
              </li>
            }
          </ul>
        </section>
      }
    }
    @if (deleting(); as asked) {
      <app-dialog #dialog labelledBy="delete-type" (closed)="deleting.set(null)">
        <h2 id="delete-type">{{ 'types.deleteTitle' | translate: { name: asked.name } }}</h2>
        <p>{{ 'types.deleteText' | translate }}</p>
        <app-confirm
          yes="quizzes.confirmDelete"
          no="quizzes.cancel"
          (cancelled)="dialog.close()"
          (confirmed)="dialog.close(); remove(asked.type, asked.name)"
        />
      </app-dialog>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    h3 {
      font-size: var(--text-body);
    }
    h4 {
      margin: 0;
      font-family: var(--font-body);
      font-size: var(--text-body);
      font-weight: var(--font-weight-strong);
    }
    .tag {
      display: flex;
      gap: var(--space-2);
      align-items: center;
      font-weight: var(--font-weight-strong);
    }
  `,
  host: { '(window:online)': 'recover()' },
})
export class AdminTypes {
  private readonly api = inject(AdminApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly renameForm = viewChild<TitleForm>('renameForm');
  protected readonly panel = inject(AdminPanel);
  protected readonly maxName = MAX_TYPE_NAME;

  private asked: Subscription | null = null;
  /** In the order in which they are shown, which a new name does not change. */
  protected readonly types = signal<AdminType[] | null>(null);
  protected readonly error = signal<unknown>(null);
  protected readonly renaming = signal<string | null>(null);
  /** The type that "Delete" was pressed for, under the name its row has. */
  protected readonly deleting = signal<{ type: AdminType; name: string } | null>(null);
  protected readonly draft = signal('');
  protected readonly rejected = signal<RejectedTitle | null>(null);
  protected readonly groups = computed(() => {
    const types = this.types() ?? [];
    return [
      { label: 'admin.types.made', types: types.filter((type) => !type.builtIn) },
      { label: 'types.builtIn', types: types.filter((type) => type.builtIn) },
    ].filter((group) => group.types.length);
  });

  constructor() {
    // At first, and whenever the lists are asked for anew.
    effect(() => {
      this.panel.refreshed();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.asked?.unsubscribe();
    this.asked = this.api
      .questionTypes()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (types) => {
          this.error.set(null);
          const language = this.translate.currentLang() ?? 'en';
          // Those of hosts by name; the built-in ones as the server has them.
          this.types.set(
            [...types].sort((a, b) =>
              a.builtIn || b.builtIn ? 0 : a.name.localeCompare(b.name, language),
            ),
          );
        },
        error: (error: unknown) => {
          if (!this.panel.left(error)) {
            this.error.set(error);
          }
        },
      });
  }

  protected recover(): void {
    if (this.error()) {
      this.load();
    }
  }

  protected startRenaming(type: AdminType): void {
    if (this.panel.busy()) {
      return;
    }
    this.draft.set(type.name);
    this.rejected.set(null);
    this.panel.notice.set(null);
    this.panel.problem.set(null);
    this.renaming.set(type.id);
    afterNextRender(() => this.renameForm()?.focus(), { injector: this.injector });
  }

  protected stopRenaming({ id }: AdminType): void {
    this.renaming.set(null);
    this.focus(id, '.rename');
  }

  protected rename(type: AdminType, name: string): void {
    this.change(type, { name: name.trim() }, 'types.renamed');
  }

  protected setHidden(type: AdminType, hidden: boolean): void {
    this.change(type, { hidden }, hidden ? 'types.hiddenNow' : 'types.shownNow');
  }

  private change(
    type: AdminType,
    change: { name: string } | { hidden: boolean },
    done: string,
  ): void {
    if (this.panel.busy()) {
      return;
    }
    this.panel.begin();
    this.api
      .changeType(type.id, change)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (changed) => {
          this.panel.busy.set(false);
          this.types.update((types) =>
            types!.map((other) => (other.id === changed.id ? changed : other)),
          );
          const key = `questionType.${changed.id}.name`;
          const translated = this.translate.instant(key);
          const name = translated === key ? changed.name : translated;
          this.panel.notice.set({ key: done, params: { name } });
          if ('name' in change) {
            this.renaming.set(null);
            this.focus(type.id, '.rename');
          }
        },
        error: (error: unknown) => {
          this.panel.busy.set(false);
          const fault = toProblem(error).fields.find(({ pointer }) => pointer === '/name');
          if (fault && 'name' in change) {
            this.rejected.set({ title: this.draft(), error: fault });
            this.renameForm()?.focus();
          } else {
            this.panel.failed(error);
          }
        },
      });
  }

  protected askToDelete(type: AdminType, name: string): void {
    if (!this.panel.busy()) {
      this.deleting.set({ type, name });
    }
  }

  protected remove({ id }: AdminType, name: string): void {
    if (this.panel.busy()) {
      return;
    }
    this.panel.begin();
    this.api
      .deleteType(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.panel.busy.set(false);
          const rows = () => [...this.host.nativeElement.querySelectorAll<HTMLElement>('li')];
          const at = rows().findIndex((row) => row.dataset['type'] === id);
          this.types.update((types) => types!.filter((other) => other.id !== id));
          this.panel.notice.set({ key: 'types.deleted', params: { name } });
          // The row that takes its place, else the heading.
          afterNextRender(
            () =>
              (
                rows()[at]?.querySelector('button') ??
                this.host.nativeElement.querySelector<HTMLElement>('h2')
              )?.focus(),
            { injector: this.injector },
          );
        },
        error: (error: unknown) => {
          this.panel.busy.set(false);
          this.panel.failed(error);
        },
      });
  }

  private focus(id: string, selector: string): void {
    const within = `[data-type="${CSS.escape(id)}"] ${selector}`;
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(within)?.focus(), {
      injector: this.injector,
    });
  }
}
