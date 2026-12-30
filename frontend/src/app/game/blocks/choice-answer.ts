import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { OrStored } from '../../quizzes/blocks/or-stored';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { Block } from '../game-state';
import { Selection, optionKey, options, selected } from './choice';

/** The button of "select all that apply"; with one to pick, a press sends. */
export function choiceSubmit(definition: Block, draft: unknown) {
  if (!definition['multiple']) {
    return null;
  }
  const count = selected(draft).length;
  const key = count === 0 ? 'answer.send' : count === 1 ? 'answer.sendOne' : 'answer.sendMany';
  return { key, count, ready: count > 0, describedBy: 'choice-final' };
}

/** The options as large buttons on a phone. */
@Component({
  selector: 'app-choice-answer',
  imports: [AnswerMark, Icon, OrStored, TranslatePipe],
  template: `
    @if (multiple() && !sent()) {
      <p class="strong" id="choice-how">{{ 'answer.selectAll' | translate }}</p>
    }
    <ul class="stack">
      @for (option of options(); track option.id) {
        @let chosen = picked().includes(option.id);
        @let key = optionKey(typeId(), option);
        <li>
          <button
            type="button"
            class="answer"
            [class.chosen]="chosen"
            [attr.aria-pressed]="chosen"
            [attr.aria-disabled]="locked()"
            (click)="press(option.id)"
          >
            <app-answer-mark [index]="$index" />
            <span class="grow">
              <span class="verbatim">{{ key | translate | orStored: key : option.text }}</span>
              @if (sent() && chosen) {
                <span class="yours small strong">{{ 'answer.yours' | translate }}</span>
              }
            </span>
            <!-- Only where several can be picked: a box says that it can be unticked. -->
            @if (multiple()) {
              <span class="box" aria-hidden="true">
                @if (chosen) {
                  <app-icon name="check" />
                }
              </span>
            }
          </button>
        </li>
      }
    </ul>
    @if (!sent()) {
      <p class="center soft small" id="choice-final">
        {{ (multiple() && !picked().length ? 'answer.pickFirst' : 'answer.final') | translate }}
      </p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .answer {
      display: flex;
      align-items: center;
      gap: min(var(--space-3), 3vw);
      width: 100%;
      min-height: 4rem;
      /* The border grows when chosen; the padding shrinks by as much, so that nothing moves. */
      padding: calc(var(--space-3) - var(--border-width));
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      box-shadow: var(--shadow-card);
      color: var(--color-ink);
      font: inherit;
      line-height: var(--line-tight);
      text-align: start;
      cursor: pointer;
    }
    .answer.chosen {
      padding: calc(var(--space-3) - var(--border-width-strong));
      border: var(--border-width-strong) solid var(--color-accent);
      background: var(--color-accent-wash);
    }
    /* Smaller with large text on a narrow screen: the answer's own words need the room. */
    app-answer-mark {
      font-size: min(1em, 6vw);
    }
    .box app-icon {
      width: min(1.25rem, 6vw);
      height: min(1.25rem, 6vw);
    }
    .grow {
      min-width: 0;
    }
    .yours {
      display: block;
    }
    .box {
      display: grid;
      place-items: center;
      flex: none;
      width: min(1.75rem, 9vw);
      height: min(1.75rem, 9vw);
      border: 2px solid var(--color-edge);
      /* Square also with large text: a round one would say that only one can be picked. */
      border-radius: min(var(--radius-small), 25%);
    }
    .chosen .box {
      border-color: var(--color-accent);
      background: var(--color-accent);
      color: var(--color-on-accent);
    }
    .answer[aria-disabled='true'] {
      box-shadow: none;
      cursor: default;
    }
    .answer[aria-disabled='true']:not(.chosen) {
      border-style: dashed;
      background: transparent;
      color: var(--color-ink-soft);
    }
    /* Two columns on a computer or a tablet: a picture above gets the height. */
    @media (min-width: 48rem) and (min-height: 32rem) {
      ul.stack {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .answer {
        height: 100%;
      }
    }
    @media (max-height: 30em) and (min-width: 30em) {
      :host {
        gap: var(--space-2);
      }
      .answer {
        min-height: 3rem;
      }
    }
  `,
})
export class ChoiceAnswer {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  /** Nothing more can be chosen. */
  readonly locked = input.required<boolean>();
  /** The server has the answer. */
  readonly sent = input.required<boolean>();
  readonly answer = input.required<unknown>();
  readonly choose = input.required<(draft: Selection) => void>();
  readonly send = input.required<(answer: Selection) => void>();

  protected readonly optionKey = optionKey;
  protected readonly options = computed(() => options(this.definition()));
  protected readonly multiple = computed(() => !!this.definition()['multiple']);
  protected readonly picked = computed(() => selected(this.answer()));

  protected press(id: string): void {
    if (this.locked()) {
      return;
    }
    if (!this.multiple()) {
      this.send()({ selected: [id] });
      return;
    }
    const picked = this.picked();
    this.choose()({
      selected: picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id],
    });
  }
}
