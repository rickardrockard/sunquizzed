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
  Ask,
  Design,
  DesignAnswer,
  DesignCounts,
  DesignGiven,
  DesignSolution,
  TypedRight,
} from '../../game/design/design';
import type { DesignButton } from '../../game/design/button';
import { ClueStatus } from '../../game/clue-status';
import { marksOf } from '../../game/design/parts';
import { shareOf } from '../../game/design/values';
import { Worth } from '../../game/design/worth';
import { DesignView } from '../../game/design/design-view';
import { Pin, Target, markId } from '../../map/map';
import type { Places } from '../../scale/scale';
import { MapData } from '../../map/map-data';
import { Icon } from '../../ui/icon';
import { atStep, stepsOf } from './clues';

/** How long an answer counts as under way, before the preview closes the question. */
export const CLOSES_AFTER = 1100;

interface Judged {
  rule: 'near' | 'order';
  growing: boolean;
  full: number;
  none: number;
}

/**
 * How right each placed thing is, as the server judges it (docs/contracts/studio.md): near its
 * value, or in order, where the longest run in the right order is right.
 */
export function placeShares(places: Places, right: Places, judged: Judged): Record<string, number> {
  const placed = Object.keys(places).filter((id) => right[id] !== undefined);
  if (judged.rule === 'order') {
    const sorted = placed.sort((a, b) => places[a] - places[b] || right[a] - right[b]);
    const runs: string[][] = [];
    for (const id of sorted) {
      const before = runs
        .filter((run) => right[run.at(-1)!] <= right[id])
        .reduce<string[]>((best, run) => (run.length > best.length ? run : best), []);
      runs.push([...before, id]);
    }
    const longest = runs.reduce<string[]>((a, b) => (b.length > a.length ? b : a), []);
    return Object.fromEntries(placed.map((id) => [id, Number(longest.includes(id))]));
  }
  const { full, none, growing } = judged;
  return Object.fromEntries(
    placed.map((id) => {
      const [at, value] = [places[id], right[id]];
      const off = growing ? 100 * (Math.max(at / value, value / at) - 1) : Math.abs(at - value);
      return [id, off <= full ? 1 : off >= none ? 0 : (none - off) / (none - full)];
    }),
  );
}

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
  imports: [Worth, ClueStatus, DesignView, Icon, Scaled, TranslatePipe],
  templateUrl: './preview.html',
  styleUrl: './preview.css',
})
export class StudioPreview {
  readonly design = input.required<Design>();
  /** Where the quiz plays sound and video. */
  readonly playback = input<'host' | 'players'>('host');
  /** What is right, by the id of each ask that has it written. */
  readonly right = input.required<DesignSolution>();
  /** How what is placed on each scale is judged, by its ask. */
  readonly judging = input<Record<string, Judged>>({});
  /** With several parts, what a wrong and a missed one cost. */
  readonly minus = input.required<{ wrong: number; missed: number }>();
  /** What is left to do, or null: only a finished question can be answered. */
  readonly todo = input.required<string | null>();
  /** What the text of `todo` names, if it names anything. */
  readonly todoAt = input<{ thing?: number; number: number }>();
  readonly seconds = input.required<string>();
  readonly points = input.required<number>();
  /** Whether a faster answer gives more. */
  readonly bonus = input.required<boolean>();
  readonly quiz = input.required<string>();
  readonly number = input.required<number>();
  readonly total = input.required<number>();

  private readonly data = inject(MapData);
  /** Anything that changes the question starts the trial over. */
  private readonly version = computed(() => JSON.stringify([this.design(), this.right()]));
  /** With what a wrong and a missed one cost, which the phone shows beside each thing. */
  protected readonly priced = computed((): Design => {
    const seen = this.seen();
    // While the big screen plays parts, the server keeps their file from the phones.
    const kept = this.playback() === 'host' && !this.shown();
    const rows = seen.rows.map((row) =>
      row.map((area) => ({
        ...area,
        blocks: area.blocks.map((block) =>
          kept && block.parts ? { ...block, file: undefined } : block,
        ),
      })),
    );
    return { ...seen, rows, minus: this.minus() };
  });
  protected readonly answer = linkedSignal<string, DesignAnswer | null>({
    source: this.version,
    computation: () => null,
  });
  /** What the phone's view asks of its button to send; null when it asks for none. */
  protected readonly button = signal<DesignButton | null>(null);
  protected readonly sent = linkedSignal({ source: this.version, computation: () => false });
  protected readonly shown = linkedSignal({ source: this.version, computation: () => false });
  /** With clues: the one that the host has brought. */
  protected readonly step = linkedSignal({ source: this.version, computation: () => 1 });
  protected readonly steps = computed(() => stepsOf(this.design()));
  /** As players see it now: all once closed. */
  protected readonly seen = computed(() =>
    this.shown() ? this.design() : atStep(this.design(), this.step()),
  );
  /** What a right part gives at the step that is shown. */
  protected readonly now = computed(() =>
    this.step() > 1 ? (this.design().stepPoints?.[this.step() - 2] ?? 0) : this.points(),
  );
  /** What a right part gave the answer: it stays, whatever clue is brought after it was sent. */
  protected readonly worth = linkedSignal<{ sent: boolean; now: number }, number>({
    source: () => ({ sent: this.sent(), now: this.now() }),
    computation: ({ sent, now }, before) => (sent && before ? before.value : now),
  });
  /** Several may be picked, which a button sends. */
  protected readonly many = computed(() =>
    this.design().asks.some((ask) => ask.do === 'click' && ask.pick === 'many'),
  );
  protected readonly answered = computed(() => Object.keys(this.answer() ?? {}).length > 0);
  protected readonly solution = computed((): DesignSolution | undefined =>
    this.shown() ? this.right() : undefined,
  );

  /** How right each thing on each scale is. */
  private readonly placed = computed(() =>
    Object.fromEntries(
      this.design().asks.flatMap((ask) => {
        const places = this.answer()?.[ask.id] as Places | undefined;
        const judged = this.judging()[ask.id];
        return ask.do === 'place' && places && judged
          ? [[ask.id, placeShares(places, (this.right()[ask.id] ?? {}) as Places, judged)]]
          : [];
      }),
    ),
  );
  /** How right each thing that was dragged is. */
  private readonly dragged = computed(() =>
    Object.fromEntries(
      this.design().asks.flatMap((ask) => {
        if (ask.do !== 'drag') {
          return [];
        }
        const value = (this.answer()?.[ask.id] ?? {}) as Record<string, string>;
        const right = (this.right()[ask.id] ?? {}) as Record<string, string>;
        const shares = Object.entries(value).map(([id, to]) => [id, Number(right[id] === to)]);
        return [[ask.id, Object.fromEntries(shares) as Record<string, number>]];
      }),
    ),
  );
  /** What the phone shows beside each thing, once closed. */
  protected readonly result = computed(() => ({
    shares: { ...this.placed(), ...this.dragged() },
  }));

  /** Each thing that is judged by itself: how right it is, or null when it is not filled in. */
  private readonly parts = computed(() =>
    this.design().asks.flatMap((ask) => this.sharesOf(ask).map((share) => ({ ask, share }))),
  );
  private sharesOf(ask: Ask): (number | null)[] {
    const answer = this.answer();
    const value = answer?.[ask.id];
    if (ask.do === 'name') {
      const named = (value ?? {}) as Record<string, string>;
      return marksOf(this.design(), ask).map((mark) => {
        const id = markId(mark);
        return named[id] === undefined ? null : Number(named[id] === id);
      });
    }
    const right = this.right()[ask.id];
    if (ask.do === 'place' || ask.do === 'drag') {
      const shares = this.result().shares[ask.id] ?? {};
      return ask.blocks.map((id) => shares[id] ?? null);
    }
    if (value === undefined || !right) {
      return [null];
    }
    if (ask.do === 'click') {
      const picked = value as string[];
      const correct = right as string[];
      const won =
        ask.pick === 'many'
          ? picked.length === correct.length && picked.every((id) => correct.includes(id))
          : correct.includes(picked[0]);
      return [picked.length ? Number(won) : null];
    }
    if (ask.do === 'type') {
      return [shareOf(value as string | number, right as TypedRight)];
    }
    return [this.pinShare(value as Pin, right as Target)];
  }
  protected readonly several = computed(() => this.parts().length > 1);
  protected readonly tally = computed(() => ({
    right: this.parts().filter(({ share }) => share !== null && share > 0).length,
    wrong: this.parts().filter(({ share }) => share === 0).length,
    missed: this.parts().filter(({ share }) => share === null).length,
  }));

  private readonly pinned = computed(() => {
    const [ask] = this.design().asks;
    return ask.do === 'pin' && !this.several() ? ask : null;
  });
  private readonly pin = computed(() => {
    const ask = this.pinned();
    return ask ? (this.answer()?.[ask.id] as Pin | undefined) : undefined;
  });
  /** Everyone's answers, as the host's screen gets them: here the one. */
  protected readonly given = computed((): DesignGiven | undefined => {
    if (!this.shown()) {
      return undefined;
    }
    return Object.fromEntries(
      this.design().asks.flatMap((ask): [string, DesignGiven[string]][] => {
        const value = this.answer()?.[ask.id];
        const right = this.right()[ask.id];
        if (ask.do === 'place' && value !== undefined) {
          const shares = Object.values(this.placed()[ask.id] ?? {});
          const share = shares.reduce((sum, each) => sum + each, 0) / ask.blocks.length;
          return [[ask.id, [{ answer: value as Places, nickname: '', share }]]];
        }
        if (value === undefined || !right || (ask.do !== 'pin' && ask.do !== 'type')) {
          return [];
        }
        const share =
          ask.do === 'pin'
            ? this.pinShare(value as Pin, right as Target)
            : shareOf(value as string | number, right as TypedRight);
        return [[ask.id, [{ answer: value as Pin | string | number, nickname: '', share }]]];
      }),
    );
  });
  protected readonly counts = computed((): DesignCounts | undefined => {
    if (!this.shown()) {
      return undefined;
    }
    return Object.fromEntries(
      this.design().asks.flatMap((ask) => {
        const value = this.answer()?.[ask.id];
        if (ask.do === 'click') {
          const picked = (value ?? []) as string[];
          return [
            [ask.id, Object.fromEntries(ask.blocks.map((id) => [id, Number(picked.includes(id))]))],
          ];
        }
        if (ask.do === 'drag') {
          return [[ask.id, this.dragged()[ask.id]]];
        }
        if (ask.do === 'name') {
          const named = (value ?? {}) as Record<string, string>;
          const ids = marksOf(this.design(), ask).map(markId);
          return [[ask.id, Object.fromEntries(ids.map((id) => [id, Number(named[id] === id)]))]];
        }
        return [];
      }),
    );
  });
  /** For a place that was to be found: how far from it the pin is. */
  protected readonly off = computed(() => {
    const ask = this.pinned();
    const right = ask && (this.right()[ask.id] as Target | undefined);
    const pin = this.pin();
    return pin && right && 'lat' in right
      ? { distance: Math.round(km(pin, right)), name: right.name }
      : null;
  });
  /** For an area that was missed: where the pin is instead. */
  protected readonly instead = computed(() => {
    const pin = this.pin();
    return pin && !this.off() && !this.won() ? (this.data.areaAt(pin)?.name ?? '') : null;
  });
  /** How right all of it is: with one part 0 to 1. */
  private readonly share = computed(() =>
    this.parts().reduce((sum: number, { share }) => sum + (share ?? 0), 0),
  );
  protected readonly won = computed(() => this.share() > 0);
  protected readonly close = computed(() => this.share() < 1);
  /**
   * With one part, as for an answer given early, with the speed counted if it counts, and partly
   * right is less. With more, each right part gives, and wrong and missed ones cost.
   */
  private readonly awarded = computed(() => {
    if (this.several()) {
      const { right, wrong, missed } = this.tally();
      const byCount = this.design().pointsByCount;
      if (byCount) {
        return right ? byCount[right - 1] : 0;
      }
      const cost = this.minus();
      const sum = this.parts().reduce(
        (sum, { ask, share }) => sum + (share ?? 0) * (ask.points ?? this.worth()),
        0,
      );
      return Math.max(0, Math.floor(sum) - wrong * cost.wrong - missed * cost.missed);
    }
    const full = this.worth() * (this.bonus() ? 0.86 : 1);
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

  private pinShare(pin: Pin, right: Target): number {
    if ('area' in right) {
      const country = right.area.includes('-') ? right.area.split('-')[0] : undefined;
      return this.data.areaAt(pin, country)?.id === right.area ? 1 : 0;
    }
    const { full = 0, none = 0 } = right;
    const distance = km(pin, right);
    return distance <= full ? 1 : distance >= none ? 0 : (none - distance) / (none - full);
  }

  protected choose(answer: DesignAnswer): void {
    if (this.sent()) {
      return;
    }
    // What is moved or picked stays also in a question that is not finished; only sending waits.
    this.answer.set(answer);
    if (!this.todo() && !this.many() && !this.button()) {
      this.sent.set(true);
    }
  }

  protected send(): void {
    if (!this.answered() || this.button()?.press() === false) {
      return;
    }
    // A pin in a region is judged by the outlines of its country's regions, which the map may not
    // have shown.
    const countries = this.design().asks.flatMap((ask) => {
      const right = this.right()[ask.id] as Target | undefined;
      return ask.do === 'pin' && right && 'area' in right && right.area.includes('-')
        ? [right.area.split('-')[0]]
        : [];
    });
    if (!countries.length) {
      this.sent.set(true);
      return;
    }
    void Promise.all(countries.map((country) => this.data.load(country))).then(
      () => this.sent.set(true),
      () => undefined,
    );
  }

  protected again(): void {
    this.step.set(1);
    this.answer.set(null);
    this.sent.set(false);
    this.shown.set(false);
  }
}
