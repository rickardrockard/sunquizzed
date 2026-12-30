import {
  Component,
  DestroyRef,
  ElementRef,
  afterEveryRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { fromEvent, merge } from 'rxjs';
import { LANGUAGES, Language, rememberLanguage } from '../i18n/languages';
import { Icon } from './icon';

/** The bars at the bottom of the pages that have one. */
const BARS = '.stage > footer, .phone > .bar, .shell > .foot';

/**
 * Changes the language of the interface. It is named in the language that it changes to, beside a
 * globe, so that it is found by someone who cannot read the page. Every page has one.
 */
@Component({
  selector: 'app-language-choice',
  imports: [Icon, TranslatePipe],
  template: `
    <button
      #button
      type="button"
      class="button quiet"
      [attr.lang]="other().code"
      (click)="choose()"
    >
      <app-icon name="globe" /><span class="name">{{ other().name }}</span>
    </button>
    @if (failed()) {
      <!--
        Over the page: it comes a while after the press, and must move nothing. It lies below the
        button, or above one in the lower half of the window, so that the button can be pressed again.
      -->
      <div
        class="banner error failure"
        role="alert"
        [style.inset-block-start]="spot().below ? edge() : 'auto'"
        [style.inset-block-end]="spot().below ? 'auto' : edge()"
        [style.max-block-size]="'calc(' + spot().room + 'px - 2 * var(--space-2))'"
      >
        <app-icon name="alert" />
        <p class="grow">{{ 'language.failed' | translate }}</p>
        <button
          type="button"
          class="button quiet square"
          [attr.aria-label]="'host.help.close' | translate"
          (click)="dismiss()"
        >
          <app-icon name="cross" />
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
    }
    :host > .button {
      font-size: var(--text-body);
      font-weight: var(--font-weight-normal);
    }
    .failure {
      position: fixed;
      z-index: 1;
      overflow-y: auto;
      inset-inline: var(--space-2);
      max-width: 30rem;
      margin-inline: auto;
      box-shadow: var(--shadow-raised);
      font-size: var(--text-body);
      text-align: start;
    }
  `,
})
export class LanguageChoice {
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  /** The language after the one in use: with two, the other one. */
  protected readonly other = computed(() => {
    const current = LANGUAGES.findIndex(({ code }) => code === this.translate.currentLang());
    return LANGUAGES[(current + 1) % LANGUAGES.length];
  });
  protected readonly failed = signal(false);

  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');
  /**
   * The side of the button that the message is on, how far from that edge of the window it starts,
   * and how much room there is for it from there.
   */
  protected readonly spot = signal(
    { below: true, from: 0, room: 0 },
    { equal: (a, b) => a.below === b.below && a.from === b.from && a.room === b.room },
  );
  protected readonly edge = computed(() => `calc(${this.spot().from}px + var(--space-2))`);

  constructor() {
    // The button moves as the page is scrolled, resized or changed by the game.
    const keepUp = () => {
      if (this.failed()) {
        this.follow();
      }
    };
    afterEveryRender(keepUp);
    merge(fromEvent(document, 'scroll', { capture: true }), fromEvent(window, 'resize'))
      .pipe(takeUntilDestroyed())
      .subscribe(keepUp);
  }

  protected choose(): void {
    const language: Language = this.other().code;
    rememberLanguage(language);
    this.failed.set(false);
    this.translate
      .use(language)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.follow();
          this.failed.set(true);
        },
      });
  }

  /** The message goes away, and whoever closed it is back on the button to try again with. */
  protected dismiss(): void {
    this.failed.set(false);
    // Without scrolling: the button may be far down, and the question is what is being read.
    this.button().nativeElement.focus({ preventScroll: true });
  }

  /**
   * Beside the button, and never over the bar at the bottom, which holds what is pressed to play.
   * A button out of sight leaves the message at the edge that it went past.
   */
  private follow(): void {
    const { top, bottom } = this.button().nativeElement.getBoundingClientRect();
    const height = document.documentElement.clientHeight;
    const bar = document.querySelector(BARS)?.getBoundingClientRect().top ?? height;
    const end = bar > 0 ? Math.min(height, bar) : height;
    const below = top + bottom < end;
    const from = below
      ? Math.min(end, Math.max(0, bottom))
      : height - Math.min(end, Math.max(0, top));
    this.spot.set({ below, from, room: below ? end - from : height - from });
  }
}
