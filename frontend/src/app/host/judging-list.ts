import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, timer } from 'rxjs';
import { Problem, toProblem } from '../api/problem';
import { ConnectionStatus } from '../game/connection-status';
import { GameApi } from '../game/game-api';
import { GameSession } from '../game/game-session';
import { AnswerGroup, Ruling } from '../game/game-state';
import { SETTLE } from '../game/settle';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { fieldName } from '../game/design/parts';
import { useDesignTexts } from '../game/design/texts';
import { useHostTexts } from './texts';

/** A ruling that was pressed here and that the game's state does not show yet. */
interface Pressed {
  wanted: boolean;
  /** What the state said when it was pressed. */
  before: boolean | undefined;
}

/** An answer in the list; `gone` once no player in the game has given it. */
type Row = AnswerGroup & { id: string; gone?: boolean };

/** In a design with several fields, the same words may answer two of them. */
const idOf = ({ ask, key }: { ask?: string; key: string }) => `${ask ?? ''}/${key}`;

/**
 * The distinct free text answers to the current question, for the host to rule on, wherever it is
 * shown. A row never moves: new answers go to the end, and one that is gone keeps its place.
 */
@Component({
  selector: 'app-judging-list',
  imports: [ConnectionStatus, Dialog, Icon, TranslatePipe],
  template: `
    <div class="list" #list>
      <ng-content />
      <ul class="stack tight">
        @for (row of rows(); track row.id) {
          @let ruling = shown(row);
          <li [class.waiting]="ruling === undefined">
            <span class="answer">
              <span class="verbatim">{{ row.text }}</span>
              @if (field(row); as field) {
                &ngsp;<span class="soft small">{{
                  field.name ?? ('parts.field' | translate: field)
                }}</span>
              }
            </span>
            <span class="count number">
              <span aria-hidden="true">×{{ row.gone ? 0 : row.count }}</span>
              <span class="visually-hidden">{{
                'judging.givenBy' | translate: { count: row.gone ? 0 : row.count }
              }}</span>
            </span>
            <span class="choices" role="group" [attr.aria-label]="row.text">
              <button
                type="button"
                class="right"
                [attr.aria-pressed]="ruling === true"
                [attr.aria-disabled]="row.gone || null"
                (click)="rule(row, true)"
              >
                <app-icon name="check" />{{ 'judging.right' | translate }}
              </button>
              <button
                type="button"
                class="wrong"
                [attr.aria-pressed]="ruling === false"
                [attr.aria-disabled]="row.gone || null"
                (click)="rule(row, false)"
              >
                <app-icon name="cross" />{{ 'judging.wrong' | translate }}
              </button>
            </span>
          </li>
        }
      </ul>
    </div>
    <!-- Everything that comes and goes is above the button, which keeps its place. -->
    <div class="bottom stack tight">
      <app-connection-status [lost]="session.status() === 'lost'" detail="host.lostDetail" />
      @if (problem(); as problem) {
        <p class="banner error" role="alert">
          <app-icon name="alert" /><span>{{ problem.key | translate }}</span>
        </p>
      }
      <p class="center strong" role="status">
        {{
          (waiting().length === 1
            ? 'judging.oneWaits'
            : waiting().length
              ? 'judging.waits'
              : rows().length
                ? 'judging.allJudged'
                : 'judging.none'
          ) | translate: { count: waiting().length }
        }}
      </p>
      @if (closable() && !waiting().length) {
        <button type="button" class="button primary wide big done" (click)="finish()">
          {{ 'judging.done' | translate }}
        </button>
      } @else {
        <button
          type="button"
          class="button wide big rest"
          [attr.aria-disabled]="!waiting().length"
          (click)="askForRest()"
        >
          {{ 'judging.rest' | translate }}
        </button>
      }
    </div>

    @if (asked(); as asked) {
      <app-dialog labelledBy="rest-title" (closed)="this.asked.set(null)">
        <h2 id="rest-title" tabindex="-1" data-first-focus>
          {{ 'judging.restTitle' | translate }}
        </h2>
        <ul class="stack tight">
          @for (row of asked.rows; track row.id) {
            <li class="strong verbatim">{{ row.text }}</li>
          }
        </ul>
        <div class="row end">
          <button type="button" class="button" (click)="closeDialog()">
            {{ 'judging.cancel' | translate }}
          </button>
          <button type="button" class="button primary" (click)="ruleRest()">
            {{ 'judging.restConfirm' | translate }}
          </button>
        </div>
      </app-dialog>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: var(--space-2);
      min-height: 0;
    }
    .list {
      /* Holds what is positioned absolutely inside the box that scrolls. */
      position: relative;
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: var(--space-3);
      min-height: 0;
      overflow-y: auto;
      /* Room for the focus outline, which the edge of a scrolling box would cut. */
      padding: var(--space-1);
    }
    .list > ul {
      flex: none;
    }
    .list li {
      display: grid;
      /* The count has a width of its own: a growing one must not change how the text breaks. */
      grid-template-columns: minmax(0, 1fr) 3.5em;
      gap: var(--space-2);
      padding: var(--space-3);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
    }
    .list li.waiting {
      border-style: dashed;
      border-color: var(--color-edge);
    }
    /* The answer, and under it the field that it is in. */
    .answer {
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
      font-weight: var(--font-weight-strong);
    }
    .count {
      text-align: end;
    }
    .choices {
      display: grid;
      grid-template-columns: 1fr 1fr;
      grid-column: 1 / -1;
      gap: var(--space-3);
    }
    .choices button {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
      min-height: var(--size-target);
      /* The border grows when pressed; the padding shrinks by as much, so that nothing moves. */
      padding: calc(var(--space-2) - var(--border-width));
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-pill);
      background: var(--color-surface);
      color: var(--color-ink);
      font: inherit;
      cursor: pointer;
    }
    .choices button[aria-pressed='true'] {
      padding: calc(var(--space-2) - var(--border-width-strong));
      border: var(--border-width-strong) solid;
      text-decoration: underline;
    }
    .choices .right[aria-pressed='true'] {
      border-color: var(--color-correct);
      background: var(--color-correct-wash);
    }
    .choices .wrong[aria-pressed='true'] {
      border-color: var(--color-wrong);
      background: var(--color-wrong-wash);
    }
    .choices button[aria-disabled='true'] {
      border-style: dashed;
      color: var(--color-ink-soft);
      cursor: not-allowed;
    }
    .bottom {
      flex: none;
      max-height: 50%;
      overflow-y: auto;
      padding: var(--space-1);
    }
  `,
})
export class JudgingList {
  readonly pin = input.required<string>();
  /** No press is taken while true. */
  readonly wait = input(false);
  /** In a dialog: with nothing left to judge, the button at the bottom closes it. */
  readonly closable = input(false);
  readonly done = output();

  protected readonly session = inject(GameSession);
  private readonly api = inject(GameApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly dialog = viewChild(Dialog);

  private readonly question = computed(() => this.session.state()?.questionNumber ?? 0);
  protected readonly rows = linkedSignal<{ question: number; groups: AnswerGroup[] }, Row[]>({
    source: () => ({
      question: this.question(),
      groups: this.session.state()?.answers?.groups ?? [],
    }),
    computation: ({ question, groups }, previous) => {
      const before = previous?.source.question === question ? previous.value : [];
      const all = groups.map((group) => ({ ...group, id: idOf(group) }));
      const now = new Map(all.map((row) => [row.id, row]));
      const kept = before.map((row) => now.get(row.id) ?? { ...row, gone: true });
      const known = new Set(before.map((row) => row.id));
      return [...kept, ...all.filter((row) => !known.has(row.id))];
    },
  });

  private readonly pressed = signal<ReadonlyMap<string, Pressed>>(new Map());
  /** Which field the answer is in, when the question has several. */
  protected field(row: Row): { name: string | null; number: number } | null {
    const design = this.session.state()?.question?.design;
    const typed = design?.asks.filter((ask) => ask.do === 'type') ?? [];
    const at = typed.findIndex((ask) => ask.id === row.ask);
    return typed.length > 1 && at >= 0
      ? { name: fieldName(design!, typed[at]), number: at + 1 }
      : null;
  }

  /** Keys with a ruling on its way, and what to send after it, if the host has changed it. */
  private readonly sending = new Map<string, boolean | null>();
  protected readonly waiting = computed(() =>
    this.rows().filter((row) => !row.gone && this.shown(row) === undefined),
  );
  protected readonly problem = signal<Problem | null>(null);
  protected readonly asked = signal<{ question: number; rows: Row[] } | null>(null);
  /** Rows of another question have just taken the place of these: presses wait a moment. */
  private settling: Subscription | null = null;

  constructor() {
    useHostTexts();
    useDesignTexts();
    let last: number | null = null;
    effect(() => {
      const question = this.question();
      untracked(() => {
        if (last !== null && last !== question) {
          this.pressed.set(new Map());
          this.sending.clear();
          this.problem.set(null);
          this.closeDialog();
          this.settling?.unsubscribe();
          this.settling = timer(SETTLE).subscribe();
          this.list().nativeElement.scrollTop = 0;
        }
        last = question;
      });
    });
    // Once the state says something else than before the press, the state is what counts.
    effect(() => {
      const rows = this.rows();
      untracked(() => {
        const pressed = new Map(this.pressed());
        for (const row of rows) {
          if (pressed.has(row.id) && pressed.get(row.id)!.before !== row.correct) {
            pressed.delete(row.id);
          }
        }
        if (pressed.size !== this.pressed().size) {
          this.pressed.set(pressed);
        }
      });
    });
    this.destroyRef.onDestroy(() => this.settling?.unsubscribe());
  }

  /** The ruling that the row shows: what was just pressed, or what the server says. */
  protected shown(row: Row): boolean | undefined {
    const pressed = this.pressed().get(row.id);
    return pressed && pressed.before === row.correct ? pressed.wanted : row.correct;
  }

  protected rule(row: Row, correct: boolean): void {
    if (this.takesPresses() && !row.gone && this.shown(row) !== correct) {
      this.send(this.question(), [row], correct);
    }
  }

  protected askForRest(): void {
    if (this.takesPresses() && this.waiting().length) {
      this.asked.set({ question: this.question(), rows: this.waiting() });
    }
  }

  /** Only those named in the question, and of them only those that still wait. */
  protected ruleRest(): void {
    const asked = this.asked();
    this.closeDialog();
    if (!asked || asked.question !== this.question()) {
      return;
    }
    const still = new Set(this.waiting().map((row) => row.id));
    const rows = asked.rows.filter((row) => still.has(row.id));
    if (rows.length) {
      this.send(asked.question, rows, false);
    }
  }

  protected closeDialog(): void {
    this.dialog()?.close();
    this.asked.set(null);
  }

  protected finish(): void {
    if (this.takesPresses()) {
      this.done.emit();
    }
  }

  private takesPresses(): boolean {
    return !this.wait() && (!this.settling || this.settling.closed);
  }

  private send(question: number, rows: Row[], correct: boolean): void {
    this.pressed.update((pressed) => {
      const next = new Map(pressed);
      for (const row of rows) {
        next.set(row.id, { wanted: correct, before: row.correct });
      }
      return next;
    });
    const rulings: Ruling[] = [];
    for (const { id, key, ask } of rows) {
      // One at a time for each answer, so that the last press is also the last to arrive.
      if (this.sending.has(id)) {
        this.sending.set(id, correct);
      } else {
        this.sending.set(id, null);
        rulings.push({ key, ask, correct });
      }
    }
    this.post(question, rulings);
  }

  private post(question: number, rulings: Ruling[]): void {
    const token = this.session.token();
    if (!rulings.length || !token) {
      return;
    }
    this.problem.set(null);
    this.api
      .rule(this.pin(), token, question, rulings)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (question !== this.question()) {
            return;
          }
          const later: Ruling[] = [];
          for (const ruling of rulings) {
            const id = idOf(ruling);
            const next = this.sending.get(id);
            if (next === null || next === undefined || next === ruling.correct) {
              this.sending.delete(id);
            } else {
              this.sending.set(id, null);
              later.push({ ...ruling, correct: next });
            }
          }
          this.post(question, later);
        },
        error: (error: unknown) => this.failed(question, rulings, toProblem(error)),
      });
  }

  private failed(question: number, rulings: Ruling[], problem: Problem): void {
    if (problem.code === 'game_not_found') {
      this.session.end('game_not_found');
      return;
    }
    if (question !== this.question()) {
      return;
    }
    this.pressed.update((pressed) => {
      const next = new Map(pressed);
      for (const ruling of rulings) {
        this.sending.delete(idOf(ruling));
        next.delete(idOf(ruling));
      }
      return next;
    });
    if (problem.code !== 'game_moved_on') {
      this.problem.set(problem);
    }
  }
}
