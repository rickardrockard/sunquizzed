import {
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Design, DesignAnswer, DesignCounts, DesignSolution } from '../../game/design/design';
import { DesignView } from '../../game/design/design-view';
import { Icon } from '../../ui/icon';

/** How long an answer counts as under way, before the preview closes the question. */
export const CLOSES_AFTER = 1100;

/** Draws what is in the box at its own width, and scales it to the box. */
@Directive({ selector: '[appScaled]', host: { '[style.transform]': '"scale(" + scale() + ")"' } })
export class Scaled {
  readonly appScaled = input.required<number>();
  protected readonly scale = signal(1);

  constructor() {
    const element: HTMLElement = inject(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width) {
          this.scale.set(entry.contentRect.width / this.appScaled());
        }
      });
      observer.observe(element.parentElement!);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}

/** The question on the host's screen and on a player's phone, where it can be answered. */
@Component({
  selector: 'app-studio-preview',
  imports: [DesignView, Icon, Scaled, TranslatePipe],
  templateUrl: './preview.html',
  styleUrl: './preview.css',
})
export class StudioPreview {
  readonly design = input.required<Design>();
  /** The ids of the blocks that are right. */
  readonly right = input.required<string[]>();
  /** What is left to do, or null: only a finished question can be answered. */
  readonly todo = input.required<string | null>();
  readonly seconds = input.required<string>();
  readonly points = input.required<number>();
  /** Whether a faster answer gives more. */
  readonly bonus = input.required<boolean>();
  readonly quiz = input.required<string>();
  readonly number = input.required<number>();
  readonly total = input.required<number>();

  private readonly ask = computed(() => this.design().asks[0]);
  protected readonly many = computed(() => this.ask().pick === 'many');
  /** Anything that changes the question starts the trial over. */
  private readonly version = computed(() => JSON.stringify([this.design(), this.right()]));
  protected readonly answer = linkedSignal<string, DesignAnswer | null>({
    source: this.version,
    computation: () => null,
  });
  protected readonly sent = linkedSignal({ source: this.version, computation: () => false });
  protected readonly shown = linkedSignal({ source: this.version, computation: () => false });
  /** A press before the question is finished says what is missing. */
  protected readonly pressed = linkedSignal({ source: this.version, computation: () => false });
  protected readonly picked = computed(() => (this.answer()?.[this.ask().id] ?? []) as string[]);
  protected readonly solution = computed((): DesignSolution | undefined =>
    this.shown() ? { [this.ask().id]: this.right() } : undefined,
  );
  protected readonly counts = computed((): DesignCounts | undefined =>
    this.shown()
      ? {
          [this.ask().id]: Object.fromEntries(
            this.ask().blocks.map((id) => [id, this.picked().includes(id) ? 1 : 0]),
          ),
        }
      : undefined,
  );
  protected readonly won = computed(() => {
    const picked = this.picked();
    const right = this.right();
    return this.many()
      ? picked.length === right.length && picked.every((id) => right.includes(id))
      : right.includes(picked[0]);
  });
  /** As for an answer given early, with the speed counted if it counts. */
  private readonly awarded = computed(() => Math.round(this.points() * (this.bonus() ? 0.86 : 1)));
  protected readonly one = computed(() => this.awarded() === 1);
  protected readonly award = computed(() => this.awarded().toLocaleString(this.language() ?? 'en'));
  private readonly language = inject(TranslateService).currentLang;

  constructor() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
    effect(() => {
      this.version();
      clearTimeout(timer);
      if (this.sent()) {
        untracked(() => (timer = setTimeout(() => this.shown.set(true), CLOSES_AFTER)));
      }
    });
  }

  protected choose(answer: DesignAnswer): void {
    if (this.sent()) {
      return;
    }
    if (this.todo()) {
      this.pressed.set(true);
      return;
    }
    this.answer.set(answer);
    if (!this.many()) {
      this.sent.set(true);
    }
  }

  protected send(): void {
    if (this.picked().length) {
      this.sent.set(true);
    }
  }

  protected again(): void {
    this.answer.set(null);
    this.sent.set(false);
    this.shown.set(false);
  }
}
