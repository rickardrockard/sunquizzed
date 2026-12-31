import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { LoginLink } from '../../account/login-link';
import { Problem, asksForReload, toProblem } from '../../api/problem';
import { focusIsElsewhere } from '../../focus';
import { Confirm } from '../../admin/confirm';
import { Dialog } from '../../ui/dialog';
import { Icon } from '../../ui/icon';
import { MAX_TYPE_NAME, QuestionType, QuizApi } from '../quiz-api';
import { RejectedTitle, TitleForm } from '../title-form';

/** What a host can do with a question type of their own: rename, hide, show again and delete it. */
@Component({
  selector: 'app-own-type',
  imports: [Confirm, Dialog, Icon, LoginLink, TitleForm, TranslatePipe],
  template: `
    @if (renaming()) {
      <app-title-form
        #form
        [inputId]="'name-' + type().id"
        label="types.form.name"
        submitLabel="quizzes.save"
        [max]="maxName"
        [(title)]="draft"
        [busy]="pending()"
        [rejected]="rejected()"
        (save)="change({ name: $event.trim() })"
        (keydown.escape)="stopRenaming()"
      >
        <button type="button" class="button" (click)="stopRenaming()">
          {{ 'quizzes.cancel' | translate }}
        </button>
      </app-title-form>
    } @else {
      <div class="row">
        <button
          type="button"
          class="button rename"
          [attr.aria-label]="'types.renameNamed' | translate: { name: name() }"
          [attr.aria-disabled]="pending()"
          (click)="startRenaming()"
        >
          <app-icon name="edit" />{{ 'quizzes.rename' | translate }}
        </button>
        <!-- Last, so that its two texts move no other button. -->
        <button
          type="button"
          class="button"
          [attr.aria-label]="
            (type().hidden ? 'types.showNamed' : 'types.hideNamed') | translate: { name: name() }
          "
          [attr.aria-disabled]="pending()"
          (click)="change({ hidden: !type().hidden })"
        >
          {{ (type().hidden ? 'types.show' : 'types.hide') | translate }}
        </button>
      </div>
      <!-- On a line of its own, where the two texts above move it nowhere. -->
      <button
        type="button"
        class="button delete"
        [attr.aria-label]="'types.deleteNamed' | translate: { name: name() }"
        [attr.aria-disabled]="pending()"
        (click)="askToDelete()"
      >
        <app-icon name="trash" />{{ 'types.delete' | translate }}
      </button>
    }
    @if (asking()) {
      <app-dialog #dialog [labelledBy]="'delete-' + type().id" (closed)="asking.set(false)">
        <h2 [id]="'delete-' + type().id">
          {{ 'types.deleteTitle' | translate: { name: name() } }}
        </h2>
        <p>{{ 'types.deleteText' | translate }}</p>
        <app-confirm
          yes="quizzes.confirmDelete"
          no="quizzes.cancel"
          (cancelled)="dialog.close()"
          (confirmed)="dialog.close(); remove()"
        />
      </app-dialog>
    }
    <!-- Under the buttons: what appears must not move the one just pressed. -->
    <p class="small soft" role="status">
      @if (done(); as key) {
        {{ key | translate: { name: name() } }}
      }
    </p>
    @if (problem(); as problem) {
      <div class="banner error" role="alert">
        <app-icon name="alert" />
        <div class="stack tight">
          <p>{{ problem.key | translate }}</p>
          @if (asksForReload(problem)) {
            <p>{{ 'errors.reload' | translate }}</p>
          }
          @if (problem.code === 'login_required') {
            <a class="button" appLogin [newTab]="true">{{ 'account.logInNewTab' | translate }}</a>
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .delete {
      align-self: start;
    }
    [role='status']:empty {
      position: absolute;
    }
  `,
})
export class OwnType {
  readonly type = input.required<QuestionType>();
  /** Its name, as the card shows it. */
  readonly name = input.required<string>();
  readonly changed = output<QuestionType>();
  readonly deleted = output<void>();

  private readonly api = inject(QuizApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly form = viewChild<TitleForm>('form');

  protected readonly maxName = MAX_TYPE_NAME;
  protected readonly asksForReload = asksForReload;
  protected readonly renaming = signal(false);
  protected readonly draft = signal('');
  protected readonly rejected = signal<RejectedTitle | null>(null);
  protected readonly pending = signal(false);
  protected readonly asking = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  /** What says that the change was made. */
  protected readonly done = signal<string | null>(null);

  protected startRenaming(): void {
    if (this.pending()) {
      return;
    }
    this.draft.set(this.type().name);
    this.rejected.set(null);
    this.problem.set(null);
    this.done.set(null);
    this.renaming.set(true);
    afterNextRender(() => this.form()?.focus(), { injector: this.injector });
  }

  protected stopRenaming(): void {
    this.renaming.set(false);
    this.focusRename();
  }

  protected change(change: { name: string } | { hidden: boolean }): void {
    if (this.pending()) {
      return;
    }
    this.pending.set(true);
    this.problem.set(null);
    this.done.set(null);
    this.api
      .changeType(this.type().id, change)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (type) => {
          this.pending.set(false);
          const stayed = !focusIsElsewhere(this.host.nativeElement);
          this.changed.emit(type);
          if ('name' in change) {
            this.done.set('types.renamed');
            this.renaming.set(false);
            if (stayed) {
              this.focusRename();
            }
          } else {
            this.done.set(change.hidden ? 'types.hiddenNow' : 'types.shownNow');
          }
        },
        error: (error: unknown) => {
          this.pending.set(false);
          const problem = toProblem(error);
          const fault = problem.fields.find(({ pointer }) => pointer === '/name');
          if (fault && 'name' in change) {
            this.rejected.set({ title: this.draft(), error: fault });
            this.form()?.focus();
          } else {
            this.problem.set(problem);
          }
        },
      });
  }

  protected askToDelete(): void {
    if (!this.pending()) {
      this.problem.set(null);
      this.done.set(null);
      this.asking.set(true);
    }
  }

  protected remove(): void {
    this.pending.set(true);
    this.api
      .deleteType(this.type().id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.deleted.emit(),
        error: (error: unknown) => {
          this.pending.set(false);
          const problem = toProblem(error);
          // Gone already, such as after an answer that was lost.
          if (problem.code === 'question_type_not_found') {
            this.deleted.emit();
          } else {
            this.problem.set(problem);
          }
        },
      });
  }

  private focusRename(): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.rename')?.focus(), {
      injector: this.injector,
    });
  }
}
