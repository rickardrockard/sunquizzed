import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { LoadError } from '../api/load-error';
import { QuestionSummary } from '../quizzes/editor/question-summary';
import { Question, QuestionType, Quiz } from '../quizzes/quiz-api';
import { Icon } from '../ui/icon';
import { AdminApi, AdminProblem, AdminType, adminProblem } from './admin-api';
import { AdminPanel } from './admin-panel';
import { Confirm } from './confirm';

/** A user's quiz, to read and to delete. Nothing in it can be changed. */
@Component({
  selector: 'app-admin-quiz',
  imports: [Confirm, Icon, LoadError, QuestionSummary, TranslatePipe],
  template: `
    @if (asked()) {
      <div class="stack tight" role="group" aria-labelledby="delete-quiz">
        <p class="strong" id="delete-quiz">
          {{ 'quizzes.deleteQuestion' | translate: { title: title() } }}
        </p>
        <app-confirm
          yes="quizzes.confirmDelete"
          [busy]="busy()"
          (cancelled)="keep()"
          (confirmed)="remove()"
        />
      </div>
    } @else {
      <div class="row">
        <button type="button" class="button back" (click)="back.emit()">
          <app-icon name="back" />{{ 'admin.quiz.back' | translate }}
        </button>
        <button type="button" class="button delete" (click)="ask()">
          <app-icon name="trash" />{{ 'admin.quiz.delete' | translate }}
        </button>
      </div>
    }
    <p class="soft" role="status">
      @if (busy()) {
        {{ 'admin.user.saving' | translate }}
      }
    </p>
    @if (problem(); as problem) {
      <div class="banner error" role="alert">
        <app-icon name="alert" />
        <div class="stack tight">
          <p>{{ problem.key | translate }}</p>
          @if (problem.outcomeUnknown) {
            <p>{{ 'admin.errors.unknownOutcome' | translate }}</p>
          }
        </div>
      </div>
    }

    <h3 class="verbatim">{{ title() }}</h3>
    @if (error(); as error) {
      <app-load-error role="alert" [error]="error" (retry)="load()" />
    } @else if (quiz(); as quiz) {
      <ol class="stack tight">
        @for (question of quiz.questions; track question.id; let i = $index) {
          <li class="stack tight">
            <h4>{{ 'editor.question' | translate: { number: i + 1 } }}</h4>
            <app-question-summary
              [question]="question"
              [definition]="definition(question)"
              [quizTiming]="quiz.timing"
            />
          </li>
        } @empty {
          <li class="soft">{{ 'admin.quiz.empty' | translate }}</li>
        }
      </ol>
      @if (quiz.questions.length) {
        <button type="button" class="button end" (click)="back.emit()">
          <app-icon name="back" />{{ 'admin.quiz.back' | translate }}
        </button>
      }
    } @else {
      <p class="soft">{{ 'quiz.loading' | translate }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
    }
    h3 {
      font-size: var(--text-large);
    }
    h4 {
      margin: 0;
      font-family: var(--font-body);
      font-size: var(--text-body);
    }
    ol > li {
      padding: var(--space-3);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
    }
    .end {
      align-self: flex-start;
    }
    [role='status']:empty {
      position: absolute;
    }
  `,
})
export class AdminQuiz implements OnInit {
  readonly quizId = input.required<string>();
  readonly title = input.required<string>();
  /** A deletion is under way. */
  readonly busy = model(false);
  readonly back = output();
  /** It is gone, by this or already. */
  readonly deleted = output();

  private readonly api = inject(AdminApi);
  private readonly panel = inject(AdminPanel);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly quiz = signal<Quiz | null>(null);
  private readonly types = signal<AdminType[]>([]);
  protected readonly error = signal<unknown>(null);
  protected readonly asked = signal(false);
  protected readonly problem = signal<AdminProblem | null>(null);

  ngOnInit(): void {
    this.load();
    this.focus('.back');
  }

  protected load(): void {
    this.error.set(null);
    forkJoin([this.api.quiz(this.quizId()), this.api.questionTypes()])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ([quiz, types]) => {
          this.types.set(types);
          this.quiz.set(quiz);
        },
        error: (error: unknown) => {
          if (adminProblem(error).code === 'quiz_not_found') {
            // A deletion under way ends with this view, so its answer never comes.
            this.busy.set(false);
            this.deleted.emit();
          } else if (!this.panel.left(error)) {
            this.error.set(error);
          }
        },
      });
  }

  protected definition(question: Question): QuestionType | null {
    const type = this.types().find(({ id }) => id === question.typeId);
    return type ? { ...type, own: false } : null;
  }

  protected ask(): void {
    this.problem.set(null);
    this.asked.set(true);
    this.focus('.cancel');
  }

  protected keep(): void {
    if (!this.busy()) {
      this.asked.set(false);
      this.focus('.delete');
    }
  }

  protected remove(): void {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.problem.set(null);
    this.api
      .deleteQuiz(this.quizId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.deleted.emit();
        },
        error: (error: unknown) => {
          this.busy.set(false);
          if (adminProblem(error).code === 'quiz_not_found') {
            this.deleted.emit();
          } else if (!this.panel.left(error)) {
            this.problem.set(adminProblem(error));
          }
        },
      });
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
