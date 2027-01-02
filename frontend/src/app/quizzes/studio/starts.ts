import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Help } from '../../help/help';
import { Icon } from '../../ui/icon';
import { OrStored } from '../or-stored';
import { Question, QuestionType } from '../quiz-api';
import { ReadyApi, ReadyQuiz } from '../ready-api';
import { ReadyIslands } from '../ready-islands';
import { groupTypes } from '../types/type-groups';
import { OwnType } from './own-type';

/** What an info page is begun from. */
export type PageStart = 'section' | 'instructions';

/**
 * What to begin a question or an info page from: a type, an empty question, or a ready-made one.
 * One's own types are also renamed and hidden here.
 */
@Component({
  selector: 'app-studio-starts',
  imports: [Help, Icon, NgTemplateOutlet, OrStored, OwnType, ReadyIslands, TranslatePipe],
  template: `
    <p class="visually-hidden" role="status">
      @if (removed(); as name) {
        {{ 'types.deleted' | translate: { name } }}
      }
    </p>
    @for (group of pagesOnly() ? [] : groups(); track group.label) {
      <section class="stack tight" [attr.aria-labelledby]="group.label">
        <h2 [id]="group.label">{{ group.label | translate }}</h2>
        @if (group.label === 'studio.yours') {
          <p class="soft small">{{ 'types.hideHelp' | translate }}</p>
        }
        <ul>
          @for (type of group.types; track type.id) {
            @let key = 'questionType.' + type.id + '.name';
            @let about = 'studio.about.' + type.id;
            <li>
              <!-- Hidden, it is not offered: only its owner sees it, to show it again. -->
              <button
                type="button"
                class="card-button"
                [attr.data-type]="type.id"
                [attr.aria-disabled]="type.hidden"
                (click)="type.hidden || chosen.emit(type)"
              >
                <span class="mini" aria-hidden="true">
                  @for (row of type.design.rows; track $index) {
                    <span class="r">
                      @for (area of row; track area.id) {
                        <span class="a">
                          @for (block of area.blocks; track block.id) {
                            <span
                              [class]="block.block === 'text' ? 'line' : 'box'"
                              [class.picked]="picked(type, block.id)"
                            >
                              @if (block.block !== 'text') {
                                <app-icon
                                  [name]="
                                    block.block !== 'media'
                                      ? block.block
                                      : block.kind === 'flag'
                                        ? 'flag'
                                        : block.kind
                                          ? 'note'
                                          : 'image'
                                  "
                                />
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
                <!-- Its room is kept, so that "Hide" stays where it was pressed. -->
                @if (type.own) {
                  <span class="tag" [class.unseen]="!type.hidden"
                    ><app-icon name="alert" />{{ 'types.hidden' | translate }}</span
                  >
                }
              </button>
              @if (group.label === 'studio.yours') {
                <app-own-type
                  [type]="type"
                  [name]="key | translate | orStored: key : type.name"
                  (changed)="changed.emit($event)"
                  (deleted)="remove(type)"
                />
              }
            </li>
          }
          @if (group.label === 'studio.suggestions') {
            <li>
              <button type="button" class="card-button" (click)="chosen.emit(null)">
                <span class="mini" aria-hidden="true"><app-icon name="plus" /></span>
                <span class="name">{{ 'studio.empty' | translate }}</span>
                <span class="soft">{{ 'studio.emptyAbout' | translate }}</span>
              </button>
            </li>
          }
        </ul>
      </section>
      @if (group.label === 'studio.suggestions') {
        <ng-container *ngTemplateOutlet="infoPages" />
      }
    }
    @if (pagesOnly()) {
      <ng-container *ngTemplateOutlet="infoPages" />
    } @else {
      <section class="stack tight" aria-labelledby="ready-questions">
        <h2 id="ready-questions">{{ 'studio.readyMade.title' | translate }}</h2>
        <p class="soft">{{ 'studio.readyMade.hint' | translate }}</p>
        @if (ready.hasValue()) {
          <div class="row">
            @for (quiz of offered(); track quiz.id) {
              @let flag = quiz.id === flagQuiz;
              <div class="stack tight">
                <button
                  type="button"
                  class="button ready"
                  [attr.aria-disabled]="taking()"
                  (click)="take(quiz, flag || smallIslands(quiz.id))"
                >
                  <app-icon [name]="flag ? 'flag' : 'map'" />{{
                    flag ? ('studio.readyMade.flag' | translate) : quiz.title
                  }}
                </button>
                <!-- One question is taken: of one flag there is nothing to count or leave out. -->
                @if (!flag) {
                  <app-ready-islands [attr.data-quiz]="quiz.id" [quiz]="quiz" />
                }
              </div>
            }
          </div>
        }
        @if (ready.error() || failed()) {
          <p class="banner error" role="alert">
            <app-icon name="alert" /><span>{{ 'studio.readyMade.failed' | translate }}</span>
          </p>
          @if (ready.error()) {
            <button type="button" class="button" (click)="ready.reload()">
              {{ 'errors.retry' | translate }}
            </button>
          }
        }
      </section>
    }
    <ng-template #infoPages>
      <section class="stack tight" aria-labelledby="info-pages">
        <div class="titled">
          <h2 id="info-pages">{{ 'studio.page.group' | translate }}</h2>
          <app-help topic="pages" />
        </div>
        <ul>
          <li>
            <button type="button" class="card-button" (click)="pageChosen.emit('section')">
              <span class="mini" aria-hidden="true">
                <span class="r">
                  <span class="a"><span class="line"></span></span>
                </span>
                <span class="r">
                  <span class="a">
                    <span class="box"><app-icon name="image" /></span>
                  </span>
                </span>
              </span>
              <span class="name">{{ 'studio.page.section' | translate }}</span>
              <span class="soft">{{ 'studio.page.sectionAbout' | translate }}</span>
            </button>
          </li>
          <li>
            <button type="button" class="card-button" (click)="pageChosen.emit('instructions')">
              <span class="mini" aria-hidden="true">
                <span class="r">
                  <span class="a"><span class="line"></span></span>
                </span>
                <span class="r">
                  <span class="a">
                    <span class="line"></span>
                    <span class="line"></span>
                  </span>
                </span>
              </span>
              <span class="name">{{ 'studio.page.instructions' | translate }}</span>
              <span class="soft">{{ 'studio.page.instructionsAbout' | translate }}</span>
            </button>
          </li>
        </ul>
      </section>
    </ng-template>
  `,
  styleUrl: './starts.css',
})
export class StudioStarts {
  readonly types = input.required<QuestionType[]>();
  /** Only the starts of an info page. */
  readonly pagesOnly = input(false);
  /** A type to begin from, or null for an empty question. */
  readonly chosen = output<QuestionType | null>();
  /** A type of one's own was renamed, hidden or shown. */
  readonly changed = output<QuestionType>();
  readonly deleted = output<QuestionType>();
  /** A question of a ready-made quiz. */
  readonly readyChosen = output<Question>();
  /** An info page. */
  readonly pageChosen = output<PageStart>();

  private readonly api = inject(ReadyApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The name of the type deleted last, for those who cannot see its card go. */
  protected readonly removed = signal<string | null>(null);
  protected readonly ready = this.api.list();
  protected readonly taking = signal(false);
  protected readonly failed = signal(false);

  /** Of the flag quizzes one question is offered: six would say the same. */
  protected readonly flagQuiz = 'europe-flags';
  protected readonly offered = computed(() =>
    (this.ready.value() ?? []).filter(({ id }) => !id.endsWith('-flags') || id === this.flagQuiz),
  );
  private readonly choices = viewChildren(ReadyIslands);
  protected smallIslands(id: string): boolean {
    return (
      this.choices()
        .find((each) => each.quiz().id === id)
        ?.smallIslands() ?? true
    );
  }

  protected picked(type: QuestionType, block: string): boolean {
    return type.design.asks.some((ask) => ask.blocks.includes(block));
  }

  /** The focus goes to the card that takes the deleted one's place. */
  protected remove(type: QuestionType): void {
    const cards = () => [...this.host.nativeElement.querySelectorAll<HTMLElement>('.card-button')];
    const at = cards().findIndex((card) => card.dataset['type'] === type.id);
    const key = `questionType.${type.id}.name`;
    const translated: string = this.translate.instant(key);
    this.removed.set(translated === key ? type.name : translated);
    this.deleted.emit(type);
    afterNextRender(() => cards()[at]?.focus(), { injector: this.injector });
  }

  /** Each of them has one question. */
  protected take({ id }: ReadyQuiz, smallIslands: boolean): void {
    if (this.taking()) {
      return;
    }
    this.taking.set(true);
    this.failed.set(false);
    this.api
      .questions(id, smallIslands)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ([question]) => this.readyChosen.emit(question),
        error: () => {
          this.taking.set(false);
          this.failed.set(true);
        },
      });
  }

  private readonly translate = inject(TranslateService);
  private readonly language = this.translate.currentLang;

  protected readonly groups = computed(() => {
    const listed = this.types().filter((type) => type.own || !type.hidden);
    const groups = groupTypes(listed, this.translate, this.language() ?? 'en');
    const of = (label: string) => groups.find((group) => group.label === label)?.types ?? [];
    return [
      { label: 'studio.yours', types: of('types.yours') },
      { label: 'studio.suggestions', types: of('types.builtIn') },
      { label: 'types.others', types: of('types.others') },
    ].filter((group) => group.label === 'studio.suggestions' || group.types.length);
  });
}
