import { Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { OrStored } from '../blocks/or-stored';
import { canEdit } from '../blocks/registry';
import { QuestionType } from '../quiz-api';
import { RETIRED_TYPES } from '../retired-types';
import { groupTypes } from '../types/type-groups';

/** What to begin a question from: the types with a design, an empty one, and the old kind. */
@Component({
  selector: 'app-studio-starts',
  imports: [Icon, OrStored, TranslatePipe],
  template: `
    @for (group of groups(); track group.label) {
      <section class="stack tight" [attr.aria-labelledby]="group.label">
        <h2 [id]="group.label">{{ group.label | translate }}</h2>
        <ul>
          @for (type of group.types; track type.id) {
            @let key = 'questionType.' + type.id + '.name';
            @let about = 'studio.about.' + type.id;
            <li>
              <button type="button" (click)="chosen.emit(type)">
                <span class="mini" aria-hidden="true">
                  @for (row of type.design!.rows; track $index) {
                    <span class="r">
                      @for (area of row; track area.id) {
                        <span class="a">
                          @for (block of area.blocks; track block.id) {
                            <span
                              [class]="block.block === 'text' ? 'line' : 'box'"
                              [class.picked]="type.design!.asks[0].blocks.includes(block.id)"
                            >
                              @if (block.block !== 'text') {
                                <app-icon [name]="block.block === 'map' ? 'map' : 'image'" />
                              }
                            </span>
                          }
                        </span>
                      }
                    </span>
                  }
                </span>
                <span class="name">{{ key | translate | orStored: key : type.name }}</span>
                @let described = about | translate;
                @if (described !== about) {
                  <span class="soft">{{ described }}</span>
                }
              </button>
            </li>
          }
          @if (group.label === 'studio.suggestions') {
            <li>
              <button type="button" (click)="chosen.emit(null)">
                <span class="mini" aria-hidden="true"><app-icon name="plus" /></span>
                <span class="name">{{ 'studio.empty' | translate }}</span>
                <span class="soft">{{ 'studio.emptyAbout' | translate }}</span>
              </button>
            </li>
          }
        </ul>
      </section>
    }
    @if (old().length) {
      <section class="stack tight" aria-labelledby="other-types">
        <h2 id="other-types">{{ 'studio.otherTypes' | translate }}</h2>
        <div class="row">
          @for (type of old(); track type.id) {
            @let key = 'questionType.' + type.id + '.name';
            <button type="button" class="button" (click)="oldChosen.emit(type.id)">
              {{ key | translate | orStored: key : type.name }}
            </button>
          }
        </div>
      </section>
    }
  `,
  styleUrl: './starts.css',
})
export class StudioStarts {
  readonly types = input.required<QuestionType[]>();
  /** A type to begin from, or null for an empty question. */
  readonly chosen = output<QuestionType | null>();
  readonly oldChosen = output<string>();

  private readonly translate = inject(TranslateService);
  private readonly language = this.translate.currentLang;

  protected readonly groups = computed(() => {
    const listed = this.types().filter((type) => type.design && !type.hidden);
    const groups = groupTypes(listed, this.translate, this.language() ?? 'en');
    const of = (label: string) => groups.find((group) => group.label === label)?.types ?? [];
    return [
      { label: 'studio.yours', types: of('types.yours') },
      { label: 'studio.suggestions', types: of('types.builtIn') },
      { label: 'types.others', types: of('types.others') },
    ].filter((group) => group.label === 'studio.suggestions' || group.types.length);
  });

  protected readonly old = computed(() =>
    this.types().filter((type) => !type.hidden && !RETIRED_TYPES.has(type.id) && canEdit(type)),
  );
}
