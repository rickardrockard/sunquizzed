import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { FormField, FormRoot } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FieldErrors } from '../blocks/field-errors';
import { OrStored } from '../blocks/or-stored';
import { contentBlock, inputBlock } from '../blocks/registry';
import { Timing } from '../../game/game-state';
import { Icon } from '../../ui/icon';
import { groupTypes } from '../types/type-groups';
import { TypeParts } from '../types/type-parts';
import { QuestionType } from '../quiz-api';
import { QuestionDraft } from './question-draft';
import { TimingChoice } from './timing-choice';

/** The fields of the open question. It holds nothing itself: everything is in the draft. */
@Component({
  selector: 'app-question-form',
  imports: [
    FieldErrors,
    FormField,
    FormRoot,
    Icon,
    NgComponentOutlet,
    NgTemplateOutlet,
    OrStored,
    TimingChoice,
    TranslatePipe,
    TypeParts,
  ],
  template: `
    @let current = draft();
    <!-- Outside the form's rebuilt part, so that focus stays here when the type changes. -->
    <div class="field">
      <label for="question-type">{{ 'editor.type' | translate }}</label>
      <select
        class="input"
        id="question-type"
        [attr.aria-invalid]="current.typeErrors().length > 0"
        [attr.aria-describedby]="current.typeErrors().length ? 'question-type-error' : null"
        (change)="choose($event)"
      >
        @let groups = typeGroups();
        @for (group of groups; track group.label) {
          @if (groups.length > 1) {
            <optgroup [label]="group.label | translate">
              <ng-container *ngTemplateOutlet="options; context: { $implicit: group.types }" />
            </optgroup>
          } @else {
            <ng-container *ngTemplateOutlet="options; context: { $implicit: group.types }" />
          }
        }
      </select>
      <ng-template #options let-listed>
        @for (type of asTypes(listed); track type.id) {
          @let key = 'questionType.' + type.id + '.name';
          @let name = key | translate | orStored: key : type.name;
          <option [value]="type.id" [selected]="type.id === current.definition.id">
            {{ type.hidden ? ('types.hiddenName' | translate: { name }) : name }}
          </option>
        }
      </ng-template>
      <app-field-errors [errors]="current.typeErrors()" errorId="question-type-error" />
      <!-- Above what differs from type to type, so that it stays where it is. -->
      <button type="button" class="button quiet new-type" (click)="newType.emit()">
        <app-icon name="plus" />{{ 'types.new' | translate }}
      </button>
      <app-type-parts class="soft small" [type]="current.definition" />
    </div>

    @for (draft of [current]; track draft.serial) {
      <!-- A press that moved the focus would show the field's error, which moves the button. -->
      <form class="stack" [formRoot]="draft.form" (mousedown)="keepFocus($event)">
        @for (editor of contentEditors(); track $index) {
          <ng-container
            *ngComponentOutlet="
              editor;
              inputs: {
                field: draft.form.content[$index],
                submitted: draft.submitted(),
                idPrefix: $index ? 'question-' + ($index + 1) : 'question',
                part: parts()[$index],
                slot: $index,
              }
            "
          />
        }
        <ng-container
          *ngComponentOutlet="
            answerEditor();
            inputs: {
              field: draft.form.answer,
              definition: draft.definition,
              submitted: draft.submitted(),
              idPrefix: 'question',
            }
          "
        />

        <!-- Above the numbers: what it shows or hides below it moves none of its choices. -->
        <app-timing-choice
          [field]="draft.form.timing"
          legend="editor.timeToAnswer"
          [quizTiming]="quizTiming()"
        />

        <div class="pair">
          @let time = draft.form.timeLimitSeconds;
          @if (!time().hidden()) {
            <div class="field">
              <label for="question-time">{{ 'editor.timeLimit' | translate }}</label>
              <input
                class="input"
                id="question-time"
                type="text"
                autocomplete="off"
                inputmode="numeric"
                [formField]="time"
                [attr.aria-invalid]="errors(time()).length > 0"
                [attr.aria-describedby]="errors(time()).length ? 'question-time-error' : null"
              />
              <app-field-errors [errors]="errors(time())" errorId="question-time-error" />
            </div>
          }

          @let reading = draft.form.readingTimeSeconds;
          @if (!reading().hidden()) {
            <div class="field">
              <label for="question-reading">{{ 'editor.readingTime' | translate }}</label>
              <input
                class="input"
                id="question-reading"
                type="text"
                autocomplete="off"
                inputmode="numeric"
                [formField]="reading"
                [attr.aria-invalid]="errors(reading()).length > 0"
                [attr.aria-describedby]="
                  errors(reading()).length
                    ? 'question-reading-help question-reading-error'
                    : 'question-reading-help'
                "
              />
              <p class="soft small" id="question-reading-help">
                {{ 'editor.readingTimeHelp' | translate }}
              </p>
              <app-field-errors [errors]="errors(reading())" errorId="question-reading-error" />
            </div>
          }

          @let points = draft.form.maxPoints;
          <div class="field">
            <label for="question-points">{{ 'editor.points' | translate }}</label>
            <input
              class="input"
              id="question-points"
              type="text"
              autocomplete="off"
              inputmode="numeric"
              [formField]="points"
              [attr.aria-invalid]="errors(points()).length > 0"
              [attr.aria-describedby]="errors(points()).length ? 'question-points-error' : null"
            />
            <app-field-errors [errors]="errors(points())" errorId="question-points-error" />
          </div>
        </div>

        <ng-content />

        <div class="row end">
          <!-- aria-disabled keeps the focus on the button while the request is under way. -->
          <button
            type="button"
            class="button"
            [attr.aria-disabled]="busy()"
            (click)="cancelled.emit()"
          >
            {{ 'editor.cancel' | translate }}
          </button>
          <button type="submit" class="button primary" [attr.aria-disabled]="busy()">
            {{ 'editor.save' | translate }}
          </button>
        </div>
      </form>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .new-type {
      align-self: flex-start;
    }
    .pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(12rem, 100%), 1fr));
      gap: var(--space-4);
      align-items: start;
    }
  `,
})
export class QuestionForm {
  readonly draft = input.required<QuestionDraft>();
  /** The types to choose among. */
  readonly types = input.required<QuestionType[]>();
  readonly busy = input.required<boolean>();
  /** What a question that follows the quiz gets. */
  readonly quizTiming = input.required<Timing>();
  readonly typeChosen = output<QuestionType>();
  readonly cancelled = output();
  readonly newType = output();

  private readonly translate = inject(TranslateService);

  /** A hidden type is offered only to the question that has it. */
  protected readonly typeGroups = computed(() => {
    const { definition, base } = this.draft();
    const stored: string | undefined = base ? JSON.parse(base).typeId : undefined;
    const offered = this.types().filter(
      (type) => !type.hidden || type.id === definition.id || type.id === stored,
    );
    return groupTypes(offered, this.translate, this.translate.currentLang() ?? 'en');
  });

  protected asTypes(listed: unknown): QuestionType[] {
    return listed as QuestionType[];
  }

  protected readonly contentEditors = computed(() =>
    this.draft().definition.content.map(({ block }) => contentBlock(block)!.editor),
  );
  /** For each content block: which of its kind it is, from 1, or null if it is the only one. */
  protected readonly parts = computed(() => {
    const { content } = this.draft().definition;
    return content.map(({ block }, i) => {
      const same = (other: { block: string }) => other.block === block;
      return content.filter(same).length > 1 ? content.slice(0, i + 1).filter(same).length : null;
    });
  });
  protected readonly answerEditor = computed(() => inputBlock(this.draft().definition)!.editor);

  protected keepFocus(event: Event): void {
    if ((event.target as Element).closest('button')) {
      event.preventDefault();
    }
  }

  protected choose(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    const type = this.types().find((type) => type.id === id);
    if (type) {
      this.typeChosen.emit(type);
    }
  }

  protected errors<T>(state: { touched(): boolean; dirty(): boolean; errors(): T[] }): T[] {
    return this.draft().submitted() || (state.touched() && state.dirty()) ? state.errors() : [];
  }
}
