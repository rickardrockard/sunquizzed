import {
  Component,
  DestroyRef,
  ElementRef,
  afterEveryRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { fromEvent, merge } from 'rxjs';
import { LANGUAGES, Language, rememberLanguage } from '../i18n/languages';
import { Icon } from './icon';
import { framed } from './framed';

/** The bars at the bottom of the pages that have one. */
const BARS = '.stage > footer, .phone > .bar, .shell > .foot';

let menus = 0;

/**
 * Changes the language of the interface: a menu of the languages, each under its own name, with the
 * one in use ticked. The globe lets someone who cannot read the page find it. Every page has one.
 */
@Component({
  selector: 'app-language-choice',
  imports: [Icon, TranslatePipe],
  template: `
    <!-- In a tab of its own: the page may hold what is not saved. -->
    <a
      class="button quiet"
      href="/manual"
      target="_blank"
      [style.display]="docs() && !framed ? null : 'none'"
      >{{ 'app.manual' | translate }}</a
    >
    <button #button type="button" class="button quiet" [attr.popovertarget]="id">
      <app-icon name="globe" /><span class="name">{{ 'language.title' | translate }}</span>
    </button>
    <!-- Over the page, and closed by Escape or a press outside: the browser's own popover. -->
    <!-- Not a list: the menu can be projected into one, and its items are not that list's. -->
    <div
      #menu
      popover
      class="menu"
      role="group"
      [attr.aria-label]="'language.title' | translate"
      [id]="id"
      [style.inset-block-start]="spot().below ? edge() : 'auto'"
      [style.inset-block-end]="spot().below ? 'auto' : edge()"
      [style.--end.px]="spot().end"
      [style.max-block-size]="height()"
      (beforetoggle)="toggled($event)"
    >
      @for (language of languages; track language.code) {
        <button
          type="button"
          class="button quiet wide"
          [attr.lang]="language.code"
          [attr.aria-current]="language.code === current() ? 'true' : null"
          (click)="choose(language.code)"
        >
          <app-icon name="check" [class.unseen]="language.code !== current()" />
          {{ language.name }}
        </button>
      }
    </div>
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
        [style.max-block-size]="height()"
      >
        <app-icon name="alert" />
        <p class="grow">{{ 'language.failed' | translate }}</p>
        <button
          type="button"
          class="button quiet square"
          [attr.aria-label]="'app.close' | translate"
          (click)="dismiss()"
        >
          <app-icon name="cross" />
        </button>
      </div>
    }
  `,
  styles: `
    /* Beside the wordmark on a phone there is no room for both names: the globe says it. */
    @media (width < 30rem) {
      .name {
        font-size: 0;
      }
      .button {
        padding-inline: 0.5rem;
      }
    }
    :host {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .button {
      font-size: var(--text-body);
      font-weight: var(--font-weight-normal);
    }
    .menu {
      --width: min(12rem, 100% - 2 * var(--space-2));
      position: fixed;
      inset-inline: auto;
      /* At the button's far end, and inside the window wherever the button is. */
      inset-inline-end: clamp(var(--space-2), var(--end), 100% - var(--width) - var(--space-2));
      width: var(--width);
      margin: 0;
      overflow-y: auto;
      padding: var(--space-2);
      background: var(--color-surface);
      color: var(--color-ink);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-large);
      box-shadow: var(--shadow-raised);
    }
    .menu .button {
      justify-content: flex-start;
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
  // Escape that closes the menu is not also the game's.
  host: { '(keydown.escape)': 'open && $event.stopPropagation()' },
})
export class LanguageChoice {
  /** Whether the manual is linked here: not from a running game, nor from inside a frame. */
  readonly docs = input(true);
  protected readonly framed = framed();

  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly languages = LANGUAGES;
  protected readonly current = this.translate.currentLang;
  protected readonly id = `languages-${++menus}`;
  protected open = false;
  protected readonly failed = signal(false);

  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');
  /**
   * The side of the button that the menu and the message are on, how far from that edge of the
   * window they start, how much room there is from there, and how far the button is from the far
   * side of the window.
   */
  protected readonly spot = signal(
    { below: true, from: 0, room: 0, end: 0 },
    {
      equal: (a, b) =>
        a.below === b.below && a.from === b.from && a.room === b.room && a.end === b.end,
    },
  );
  protected readonly edge = computed(() => `calc(${this.spot().from}px + var(--space-2))`);
  protected readonly height = computed(() => `calc(${this.spot().room}px - 2 * var(--space-2))`);

  constructor() {
    // The button moves as the page is scrolled, resized or changed by the game.
    const keepUp = () => {
      if (this.open || this.failed()) {
        this.follow();
      }
    };
    afterEveryRender(keepUp);
    merge(fromEvent(document, 'scroll', { capture: true }), fromEvent(window, 'resize'))
      .pipe(takeUntilDestroyed())
      .subscribe(keepUp);
  }

  protected toggled(event: Event): void {
    this.open = (event as ToggleEvent).newState === 'open';
    if (this.open) {
      this.follow();
    }
  }

  protected choose(language: Language): void {
    // Not in the DOM of the unit tests, which has no popovers.
    this.menu().nativeElement.hidePopover?.();
    this.button().nativeElement.focus({ preventScroll: true });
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
    const { top, bottom, right } = this.button().nativeElement.getBoundingClientRect();
    const { clientHeight: height, clientWidth: width } = document.documentElement;
    const bar = document.querySelector(BARS)?.getBoundingClientRect().top ?? height;
    const end = bar > 0 ? Math.min(height, bar) : height;
    const below = top + bottom < end;
    const from = below
      ? Math.min(end, Math.max(0, bottom))
      : height - Math.min(end, Math.max(0, top));
    const room = below ? end - from : height - from;
    this.spot.set({ below, from, room, end: width - right });
  }
}
