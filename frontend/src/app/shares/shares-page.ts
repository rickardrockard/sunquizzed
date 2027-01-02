import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { AccountGuard } from '../account/account-guard';
import { LoginLink } from '../account/login-link';
import { LoginPrompt } from '../account/login-prompt';
import { Confirm } from '../admin/confirm';
import { LoadError } from '../api/load-error';
import { Problem, toProblem } from '../api/problem';
import { When } from '../history/when';
import { Points } from '../game/format';
import { joinAddress } from '../host/address';
import { QrCode } from '../host/qr-code';
import { QuizApi, questionNumbers } from '../quizzes/quiz-api';
import { useQuizTexts } from '../quizzes/texts';
import { RunApi } from '../share/share-api';
import { useShareTexts } from '../share/texts';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { Share, SharesApi } from './shares-api';
import { useSharesTexts } from './texts';
import { Help } from '../help/help';

/** What is about to be removed, if the user says so. */
interface Removal {
  share: Share;
  /** A run off the scoreboard; without it the whole link. */
  run?: { number: number; nickname?: string };
}

/**
 * The links under which one's quizzes are played alone. From a quiz, `quizId`, only those of that
 * quiz, and a new one can be made.
 */
@Component({
  selector: 'app-shares-page',
  imports: [
    Help,
    AccountGuard,
    Confirm,
    Dialog,
    Icon,
    LoadError,
    LoginLink,
    LoginPrompt,
    Points,
    QrCode,
    RouterLink,
    Shell,
    TranslatePipe,
    When,
  ],
  templateUrl: './shares-page.html',
  styles: `
    .heading {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    .address {
      overflow-wrap: anywhere;
    }
    .link {
      user-select: all;
    }
    h2 {
      overflow-wrap: anywhere;
    }
    /* Two equal columns: a button whose text changes moves none of the others. */
    .actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2);
    }
    app-qr-code {
      width: min(100%, 16rem);
    }
    ol {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    ol li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    ol .name {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
  host: { '(window:online)': 'recover()' },
})
export class SharesPage {
  /** From the route. */
  readonly quizId = input<string>();

  private readonly api = inject(SharesApi);
  private readonly runs = inject(RunApi);
  private readonly quizzes = inject(QuizApi);
  private readonly destroyRef = inject(DestroyRef);

  private readonly generation = signal(0);
  protected readonly list = this.api.list(this.generation);
  /** The quiz that a link is made of, for its title and its questions. */
  private readonly quiz = this.quizzes.quiz(this.quizId);
  protected readonly quizTitle = computed(() =>
    this.quiz.hasValue() ? this.quiz.value().title : '',
  );

  /** What the server listed, with what has been done here since. */
  protected readonly all = linkedSignal(() =>
    this.list.hasValue() ? this.list.value().shares : [],
  );
  protected readonly shares = computed(() => {
    const quizId = this.quizId();
    return this.all().filter((share) => !quizId || share.quizId === quizId);
  });
  protected readonly needsLogin = computed(
    () => !!this.list.error() && toProblem(this.list.error()).code === 'login_required',
  );

  /** What is under way, and why the last thing was not done, by share or "new". */
  protected readonly busy = signal<string | null>(null);
  protected readonly problem = signal<{ at: string; problem: Problem } | null>(null);
  protected readonly copied = signal<{ id: string; key: string } | null>(null);
  protected readonly qr = signal<string | null>(null);
  /** The share whose scoreboard is shown. */
  protected readonly shownBoard = signal<string | null>(null);
  protected readonly board = rxResource({
    params: () => this.shownBoard() ?? undefined,
    stream: ({ params }) => this.runs.board(params, null),
  });
  protected readonly asked = signal<Removal | null>(null);
  protected readonly canCopy = !!navigator.clipboard;

  /** The question for which the quiz could not be shared, with the way to it. */
  protected readonly faulty = computed(() => {
    const problem = this.problem()?.problem;
    if (problem?.code !== 'quiz_not_shareable' || !this.quiz.hasValue()) {
      return null;
    }
    const index = problem.fields
      .map(({ pointer }) => /^\/questions\/(\d+)(\/|$)/.exec(pointer)?.[1])
      .find((found) => found !== undefined);
    // The pointer is a place among questions and info pages, and the number counts questions.
    const entries = this.quiz.value().questions;
    const question = index === undefined ? undefined : entries[Number(index)];
    return question ? { number: questionNumbers(entries)[Number(index)], question } : null;
  });

  constructor() {
    useQuizTexts();
    useShareTexts();
    useSharesTexts();
  }

  protected reload(): void {
    this.generation.update((generation) => generation + 1);
    this.quiz.reload();
  }

  protected recover(): void {
    if (this.list.error() || this.quiz.error()) {
      this.reload();
    }
  }

  protected link(id: string): string {
    const publicUrl = this.list.hasValue() ? this.list.value().publicUrl : undefined;
    return `${joinAddress(publicUrl, location.origin).origin}/q/${id}`;
  }

  protected copy(id: string): void {
    navigator.clipboard.writeText(this.link(id)).then(
      () => this.copied.set({ id, key: 'shares.copied' }),
      () => this.copied.set({ id, key: 'shares.notCopied' }),
    );
  }

  protected create(): void {
    const quizId = this.quizId();
    if (!quizId || this.list.isLoading()) {
      return;
    }
    this.act('new', this.api.create(quizId), (share) => this.all.update((all) => [share, ...all]));
  }

  protected toggle({ id, open }: Share): void {
    this.act(id, this.api.setOpen(id, !open), (changed) =>
      this.all.update((all) => all.map((share) => (share.id === id ? changed : share))),
    );
  }

  protected remove({ share, run }: Removal): void {
    const { id } = share;
    if (run) {
      this.act(id, this.api.removeRun(id, run.number), () => {
        this.board.reload();
        this.generation.update((generation) => generation + 1);
      });
    } else {
      this.act(id, this.api.remove(id), () =>
        this.all.update((all) => all.filter((each) => each.id !== id)),
      );
    }
  }

  private act<T>(at: string, request: Observable<T>, done: (result: T) => void): void {
    if (this.busy() !== null) {
      return;
    }
    this.busy.set(at);
    this.problem.set(null);
    this.copied.set(null);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        this.busy.set(null);
        done(result);
      },
      error: (error: unknown) => {
        this.busy.set(null);
        this.problem.set({ at, problem: toProblem(error) });
        // Whether it was done is not known, or it was already gone: the list says which.
        if (toProblem(error).outcomeUnknown || toProblem(error).code === 'share_not_found') {
          this.generation.update((generation) => generation + 1);
        }
      },
    });
  }
}
