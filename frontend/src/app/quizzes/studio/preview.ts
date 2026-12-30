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
import {
  Design,
  DesignAnswer,
  DesignCounts,
  DesignGiven,
  DesignSolution,
} from '../../game/design/design';
import { DesignView } from '../../game/design/design-view';
import type { Pin, Target } from '../../map/map';
import { MapData } from '../../map/map-data';
import { Icon } from '../../ui/icon';

/** How long an answer counts as under way, before the preview closes the question. */
export const CLOSES_AFTER = 1100;

/** Between two places on the earth. */
export function km(a: Pin, b: Pin): number {
  const sin = (degrees: number) => Math.sin((degrees * Math.PI) / 360) ** 2;
  const cos = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
  const half = sin(b.lat - a.lat) + cos(a.lat) * cos(b.lat) * sin(b.lon - a.lon);
  return 12742 * Math.asin(Math.sqrt(half));
}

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
  /** What is right: ids of blocks, or for a pin a target, if there is one yet. */
  readonly right = input.required<string[] | Target | null>();
  /** What is left to do, or null: only a finished question can be answered. */
  readonly todo = input.required<string | null>();
  readonly seconds = input.required<string>();
  readonly points = input.required<number>();
  /** Whether a faster answer gives more. */
  readonly bonus = input.required<boolean>();
  readonly quiz = input.required<string>();
  readonly number = input.required<number>();
  readonly total = input.required<number>();

  private readonly data = inject(MapData);
  private readonly ask = computed(() => this.design().asks[0]);
  protected readonly pinned = computed(() => this.ask().do === 'pin');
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
  protected readonly picked = computed(() =>
    this.pinned() ? [] : ((this.answer()?.[this.ask().id] ?? []) as string[]),
  );
  private readonly pin = computed(() =>
    this.pinned() ? (this.answer()?.[this.ask().id] as Pin | undefined) : undefined,
  );
  protected readonly answered = computed(() => !!this.pin() || this.picked().length > 0);
  protected readonly solution = computed((): DesignSolution | undefined => {
    const right = this.right();
    return this.shown() && right ? { [this.ask().id]: right } : undefined;
  });
  /** The one pin, as the host's screen gets everyone's. */
  protected readonly given = computed((): DesignGiven | undefined => {
    const pin = this.pin();
    return this.shown() && pin
      ? { [this.ask().id]: [{ answer: pin, nickname: '', share: this.share() }] }
      : undefined;
  });
  protected readonly counts = computed((): DesignCounts | undefined =>
    this.shown() && !this.pinned()
      ? {
          [this.ask().id]: Object.fromEntries(
            this.ask().blocks.map((id) => [id, this.picked().includes(id) ? 1 : 0]),
          ),
        }
      : undefined,
  );
  /** For a place that was to be found: how far from it the pin is. */
  protected readonly off = computed(() => {
    const right = this.right();
    const pin = this.pin();
    return pin && right && 'lat' in right
      ? { distance: Math.round(km(pin, right)), name: right.name }
      : null;
  });
  /** For an area that was missed: where the pin is instead. */
  protected readonly instead = computed(() => {
    const pin = this.pin();
    return pin && !this.off() && !this.share() ? (this.data.areaAt(pin)?.name ?? '') : null;
  });
  /** How right the answer is, 0 to 1. */
  private readonly share = computed(() => {
    const right = this.right();
    if (!right) {
      return 0;
    }
    if (Array.isArray(right)) {
      const picked = this.picked();
      const won = this.many()
        ? picked.length === right.length && picked.every((id) => right.includes(id))
        : right.includes(picked[0]);
      return won ? 1 : 0;
    }
    const pin = this.pin();
    if (!pin) {
      return 0;
    }
    if ('area' in right) {
      const country = right.area.includes('-') ? right.area.split('-')[0] : undefined;
      return this.data.areaAt(pin, country)?.id === right.area ? 1 : 0;
    }
    const { full = 0, none = 0 } = right;
    const distance = km(pin, right);
    return distance <= full ? 1 : distance >= none ? 0 : (none - distance) / (none - full);
  });
  protected readonly won = computed(() => this.share() > 0);
  protected readonly close = computed(() => this.share() < 1);
  /** As for an answer given early, with the speed counted if it counts. Partly right is less. */
  private readonly awarded = computed(() => {
    const full = this.points() * (this.bonus() ? 0.86 : 1);
    return this.share() === 1 ? Math.round(full) : Math.floor(full * this.share());
  });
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
    if (!this.many() && !this.pinned()) {
      this.sent.set(true);
    }
  }

  protected send(): void {
    if (!this.answered()) {
      return;
    }
    const right = this.right();
    const region = right && 'area' in right && right.area.includes('-') ? right.area : null;
    if (!region) {
      this.sent.set(true);
      return;
    }
    // Judged by the outlines of its country's regions, which the map may not have shown.
    void this.data.load(region.split('-')[0]).then(
      () => this.sent.set(true),
      () => undefined,
    );
  }

  protected again(): void {
    this.answer.set(null);
    this.sent.set(false);
    this.shown.set(false);
  }
}
