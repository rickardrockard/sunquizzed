import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AccountGuard } from '../../account/account-guard';
import { LoginLink } from '../../account/login-link';
import { LoginPrompt } from '../../account/login-prompt';
import { LoadError } from '../../api/load-error';
import { FieldError, Problem, asksForReload, toProblem } from '../../api/problem';
import { focusIsElsewhere } from '../../focus';
import { Dialog } from '../../ui/dialog';
import { Icon } from '../../ui/icon';
import { Shell } from '../../ui/shell';
import { OrStored } from '../blocks/or-stored';
import { QuestionType, QuizApi } from '../quiz-api';
import { useQuizTexts } from '../texts';
import { RejectedTitle, TitleForm } from '../title-form';
import { MAX_TYPE_NAME, MadeType, TypeForm } from './type-form';
import { groupTypes } from './type-groups';
import { TypeParts } from './type-parts';

interface Notice {
  key: string;
  params: Record<string, string>;
  warning?: boolean;
}

/** Every question type, and making, renaming and hiding one's own. */
@Component({
  selector: 'app-types-page',
  imports: [
    AccountGuard,
    Dialog,
    Icon,
    LoadError,
    LoginLink,
    LoginPrompt,
    OrStored,
    RouterLink,
    Shell,
    TitleForm,
    TranslatePipe,
    TypeForm,
    TypeParts,
  ],
  template: `
    <app-account-guard
      [unsaved]="making() || renaming() !== null"
      (back)="types.reload()"
      (unsure)="types.reload()"
    >
      <app-shell>
        <a shellTop class="button quiet" routerLink="/quizzes">
          <app-icon name="back" />{{ 'quiz.back' | translate }}
        </a>

        <ng-container shellStatus>
          @if (pending()) {
            <span>{{ 'quizzes.saving' | translate }}</span>
          } @else if (types.isLoading()) {
            <span>{{ 'editor.loadingTypes' | translate }}</span>
          } @else if (notice(); as notice) {
            <app-icon
              [name]="notice.warning ? 'alert' : 'check'"
              [class.warning]="notice.warning"
            />
            <span>{{ notice.key | translate: notice.params }}</span>
          }
        </ng-container>

        <h1 tabindex="-1">{{ 'types.title' | translate }}</h1>
        <p>{{ 'types.intro' | translate }}</p>

        @if (needsLogin()) {
          <app-login-prompt />
        } @else if (types.error(); as error) {
          <app-load-error role="alert" [error]="error" (retry)="types.reload()" />
        } @else if (types.hasValue()) {
          <button type="button" class="button primary new" (click)="making.set(true)">
            <app-icon name="plus" />{{ 'types.new' | translate }}
          </button>

          @if (noneOfOwn()) {
            <p class="soft">{{ 'types.noneYet' | translate }}</p>
          }
          @for (group of groups(); track group.label) {
            <section class="stack tight" [attr.aria-labelledby]="group.label">
              <h2 [id]="group.label">{{ group.label | translate }}</h2>
              @if (group.label === 'types.yours') {
                <p class="soft small">{{ 'types.hideHelp' | translate }}</p>
              }
              <ul class="stack tight">
                @for (type of group.types; track type.id) {
                  @let key = 'questionType.' + type.id + '.name';
                  @let name = key | translate | orStored: key : type.name;
                  <li class="card stack tight" [attr.data-type]="type.id">
                    <h3 class="verbatim" tabindex="-1">{{ name }}</h3>
                    <app-type-parts class="soft small" [type]="type" />

                    @if (renaming() === type.id) {
                      <app-title-form
                        #renameForm
                        [inputId]="'name-' + type.id"
                        label="types.form.name"
                        submitLabel="quizzes.save"
                        [max]="maxName"
                        [(title)]="draft"
                        [busy]="pending()"
                        [rejected]="rejected()"
                        (save)="rename(type, $event)"
                        (keydown.escape)="stopRenaming(type)"
                      >
                        <button type="button" class="button" (click)="stopRenaming(type)">
                          {{ 'quizzes.cancel' | translate }}
                        </button>
                      </app-title-form>
                    } @else if (type.own) {
                      <div class="row">
                        <button
                          type="button"
                          class="button"
                          [id]="'rename-' + type.id"
                          [attr.aria-label]="'types.renameNamed' | translate: { name }"
                          [attr.aria-disabled]="pending()"
                          (click)="startRenaming(type)"
                        >
                          <app-icon name="edit" />{{ 'quizzes.rename' | translate }}
                        </button>
                        <!-- Last, so that its two texts move no other button. -->
                        <button
                          type="button"
                          class="button"
                          [attr.aria-label]="
                            (type.hidden ? 'types.showNamed' : 'types.hideNamed')
                              | translate: { name }
                          "
                          [attr.aria-disabled]="pending()"
                          (click)="setHidden(type, !type.hidden)"
                        >
                          {{ (type.hidden ? 'types.show' : 'types.hide') | translate }}
                        </button>
                      </div>
                    }

                    <!-- Under the buttons: what appears must not move the one just pressed. -->
                    @if (type.hidden) {
                      <p class="tag small">
                        <app-icon name="alert" />{{ 'types.hidden' | translate }}
                      </p>
                    }
                    @if (failed()?.id === type.id) {
                      <div class="banner error" role="alert">
                        <app-icon name="alert" />
                        <div class="stack tight">
                          <p>{{ failed()!.problem.key | translate }}</p>
                          @if (asksForReload(failed()!.problem)) {
                            <p>{{ 'errors.reload' | translate }}</p>
                          }
                          @if (failed()!.problem.code === 'login_required') {
                            <a class="button" appLogin [newTab]="true">
                              {{ 'account.logInNewTab' | translate }}
                            </a>
                          }
                        </div>
                      </div>
                    }
                  </li>
                }
              </ul>
            </section>
          }
        }

        @if (making()) {
          <app-dialog
            #dialog
            labelledBy="type-form-heading"
            [top]="true"
            (closed)="making.set(false)"
          >
            <app-type-form (made)="made($event)" (cancelled)="dialog.close()" />
          </app-dialog>
        }
      </app-shell>
    </app-account-guard>
  `,
  styles: `
    .new {
      align-self: flex-start;
    }
    h3 {
      margin: 0;
      font-size: var(--text-body);
      font-family: var(--font-body);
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
export class TypesPage {
  private readonly api = inject(QuizApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly renameForm = viewChild<TitleForm>('renameForm');

  protected readonly maxName = MAX_TYPE_NAME;
  protected readonly types = this.api.questionTypes();
  protected readonly needsLogin = computed(() => {
    const error = this.types.error();
    return !!error && toProblem(error).code === 'login_required';
  });
  /**
   * One's own first, which the page is mostly opened for. Another host's hidden type is not listed:
   * it shows only where it is used.
   */
  protected readonly groups = computed(() => {
    const listed = this.types.hasValue() ? this.types.value() : [];
    const groups = groupTypes(
      listed.filter((type) => type.own || !type.hidden),
      this.translate,
      this.translate.currentLang() ?? 'en',
    );
    const order = ['types.yours', 'types.others', 'types.builtIn'];
    return groups.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  });
  protected readonly noneOfOwn = computed(
    () => !this.groups().some((group) => group.label === 'types.yours'),
  );

  protected readonly making = signal(false);
  protected readonly renaming = signal<string | null>(null);
  protected readonly draft = signal('');
  protected readonly rejected = signal<RejectedTitle | null>(null);
  protected readonly pending = signal(false);
  protected readonly asksForReload = asksForReload;
  protected readonly failed = signal<{ id: string; problem: Problem } | null>(null);
  protected readonly notice = signal<Notice | null>(null);

  constructor() {
    useQuizTexts();
  }

  protected recover(): void {
    if (this.types.error()) {
      this.types.reload();
    }
  }

  protected made({ type, existed }: MadeType): void {
    this.making.set(false);
    const known = this.types.value() ?? [];
    this.types.set(
      known.some(({ id }) => id === type.id)
        ? known.map((other) => (other.id === type.id ? type : other))
        : [...known, type],
    );
    this.notice.set({
      key: existed ? 'types.existed' : 'types.made',
      params: { name: this.nameOf(type) },
      warning: existed,
    });
    this.focus(`[data-type="${CSS.escape(type.id)}"] h3`);
  }

  protected startRenaming(type: QuestionType): void {
    if (this.pending()) {
      return;
    }
    this.draft.set(type.name);
    this.rejected.set(null);
    this.failed.set(null);
    this.notice.set(null);
    this.renaming.set(type.id);
    afterNextRender(() => this.renameForm()?.focus(), { injector: this.injector });
  }

  protected stopRenaming({ id }: QuestionType): void {
    this.renaming.set(null);
    this.focus(`#${CSS.escape(`rename-${id}`)}`);
  }

  protected rename(type: QuestionType, name: string): void {
    this.change(type, { name: name.trim() }, 'types.renamed', (fault) => {
      this.rejected.set({ title: name, error: fault });
      this.renameForm()?.focus();
    });
  }

  protected setHidden(type: QuestionType, hidden: boolean): void {
    this.change(type, { hidden }, hidden ? 'types.hiddenNow' : 'types.shownNow');
  }

  private change(
    { id }: QuestionType,
    change: { name: string } | { hidden: boolean },
    done: string,
    refusedName?: (fault: FieldError) => void,
  ): void {
    if (this.pending()) {
      return;
    }
    this.pending.set(true);
    this.failed.set(null);
    this.notice.set(null);
    this.api
      .changeType(id, change)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (changed) => {
          this.pending.set(false);
          const item = this.host.nativeElement.querySelector(`[data-type="${CSS.escape(id)}"]`);
          const move = 'name' in change && !focusIsElsewhere(item);
          this.types.set(this.types.value()!.map((type) => (type.id === id ? changed : type)));
          this.notice.set({ key: done, params: { name: changed.name } });
          if ('name' in change) {
            this.renaming.set(null);
            if (move) {
              this.focus(`#${CSS.escape(`rename-${id}`)}`);
            }
          }
        },
        error: (error: unknown) => {
          this.pending.set(false);
          const problem = toProblem(error);
          const fault = problem.fields.find(({ pointer }) => pointer === '/name');
          if (fault && refusedName) {
            refusedName(fault);
          } else {
            this.failed.set({ id, problem });
          }
        },
      });
  }

  private nameOf(type: QuestionType): string {
    const key = 'questionType.' + type.id + '.name';
    const translated = this.translate.instant(key);
    return translated === key ? type.name : translated;
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
