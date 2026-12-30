import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { OrStored } from '../blocks/or-stored';
import { QuestionType } from '../quiz-api';
import { shapeParts } from '../studio/model';

interface Part {
  key: string;
  params?: Record<string, unknown>;
}

/** What a question type is made of, in the reader's language. */
@Component({
  selector: 'app-type-parts',
  imports: [OrStored, TranslatePipe],
  template: `
    <ul>
      @for (part of parts(); track $index) {
        <li>{{ part.key | translate: part.params }}</li>
      }
      @if (fixed().length) {
        <li>
          {{ 'types.parts.fixed' | translate }}
          @for (option of fixed(); track option.id; let last = $last) {
            @let key = 'questionType.' + type().id + '.options.' + option.id;
            <span>{{ key | translate | orStored: key : option.text }}{{ last ? '' : ', ' }}</span>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    li {
      list-style: disc inside;
    }
  `,
})
export class TypeParts {
  readonly type = input.required<QuestionType>();

  protected readonly parts = computed<Part[]>(() => {
    const { content, input, design } = this.type();
    if (design?.rows) {
      return shapeParts(design).map(({ key, count }) => ({
        key: `studio.shape.${key}${count === 1 ? '' : 's'}`,
        params: { count },
      }));
    }
    if (!content) {
      return [];
    }
    const texts = content.filter(({ block }) => block === 'text').length;
    const files = content.filter(({ block }) => block === 'media').length;
    const unknown = texts + files < content.length;
    const answer =
      input.block === 'choice'
        ? input['multiple'] === true
          ? 'types.parts.pickSeveral'
          : 'types.parts.pickOne'
        : input.block === 'free-text'
          ? 'types.parts.write'
          : input.block === 'pairing'
            ? 'types.parts.pair'
            : 'types.parts.unknown';
    return [
      { key: 'types.parts.text' },
      ...(files
        ? [
            {
              key: files === 1 ? 'types.parts.oneFile' : 'types.parts.files',
              params: { count: files },
            },
          ]
        : []),
      ...(unknown ? [{ key: 'types.parts.unknown' }] : []),
      { key: answer },
    ];
  });

  protected readonly fixed = computed(
    () => (this.type().input?.['options'] as { id: string; text: string }[] | undefined) ?? [],
  );
}
