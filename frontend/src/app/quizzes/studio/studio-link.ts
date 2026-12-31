import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { toProblem } from '../../api/problem';
import { Icon } from '../../ui/icon';
import { LinkFetch, LinkFetches, LinkRequest, underWay } from '../media/link-api';
import { MediaFile } from '../media/media-api';
import { formatTime, parseTime } from './times';

const CHOICES = [
  { value: 'sound', key: 'studio.link.sound' },
  { value: 'video', key: 'studio.link.video' },
] as const;

const STATES: Record<string, string> = {
  waiting: 'studio.link.state.waiting',
  fetching: 'studio.link.state.fetching',
  saving: 'studio.link.state.saving',
  done: 'studio.link.state.done',
};

const FAILED: Record<string, string> = {
  link_unavailable: 'studio.link.failed.unavailable',
  link_too_long: 'studio.link.failed.tooLong',
  link_timeout: 'studio.link.failed.timeout',
  metube_unavailable: 'studio.link.failed.metube',
  file_too_large: 'studio.link.failed.tooLarge',
  unsupported_file: 'studio.link.failed.unsupported',
  own_storage_full: 'studio.link.failed.ownFull',
  storage_full: 'studio.link.failed.full',
};

/**
 * A link to YouTube as the third way to give a sound or video its file. The server fetches it, also
 * if the page is left; the file then lands among the host's own.
 */
@Component({
  selector: 'app-studio-link',
  imports: [Icon, TranslatePipe],
  template: `
    @if (off()) {
      <p class="banner" role="alert">
        <app-icon name="alert" /><span>{{ 'studio.link.off' | translate }}</span>
      </p>
    } @else {
      <form class="stack tight" novalidate (submit)="send($event)">
        <label class="stack tight">
          <span class="small strong">{{ 'studio.link.label' | translate }}</span>
          <input
            class="input url"
            type="url"
            autocomplete="off"
            [value]="url()"
            (input)="write($any($event.target).value)"
          />
        </label>
        <fieldset class="row as">
          <legend class="visually-hidden">{{ 'studio.link.as' | translate }}</legend>
          @for (choice of choices; track choice.value) {
            <label class="check">
              <input
                type="radio"
                [name]="name"
                [value]="choice.value"
                [checked]="what() === choice.value"
                (change)="what.set(choice.value)"
              />
              <span>{{ choice.key | translate }}</span>
            </label>
          }
        </fieldset>
        @if (max(); as max) {
          <p class="banner" role="alert">
            <app-icon name="alert" /><span>{{
              'studio.link.piece' | translate: { time: time(max) }
            }}</span>
          </p>
          <div class="row ends">
            <label class="stack tight">
              <span class="small soft">{{ 'studio.link.from' | translate }}</span>
              <input
                class="input from"
                autocomplete="off"
                [value]="from()"
                (input)="from.set($any($event.target).value)"
              />
            </label>
            <label class="stack tight">
              <span class="small soft">{{ 'studio.link.to' | translate }}</span>
              <input
                class="input to"
                autocomplete="off"
                [value]="to()"
                (input)="to.set($any($event.target).value)"
              />
            </label>
          </div>
        }
        @if (refusal(); as key) {
          <p class="field-error" role="alert"><app-icon name="alert" />{{ key | translate }}</p>
        }
        <button type="submit" class="button fetch" [attr.aria-disabled]="busy()">
          {{ 'studio.link.fetch' | translate }}
        </button>
      </form>
    }

    @for (fetch of shown(); track fetch.id) {
      <div class="fetched stack tight" role="group" [attr.aria-label]="title(fetch)">
        <p class="verbatim strong">{{ title(fetch) }}</p>
        @if (fetch.state === 'failed') {
          <p class="banner error" role="alert">
            <app-icon name="alert" /><span>{{ failedKey(fetch) | translate }}</span>
          </p>
        } @else {
          @if (fetch.state === 'done') {
            <progress max="1" value="1" [attr.aria-label]="title(fetch)"></progress>
          } @else if (fetch.state === 'fetching' && fetch.percent !== undefined) {
            <progress max="100" [value]="fetch.percent" [attr.aria-label]="title(fetch)"></progress>
          } @else {
            <progress [attr.aria-label]="title(fetch)"></progress>
          }
          <p class="small row">
            <span role="status">{{ states[fetch.state] | translate }}</span>
            @if (fetch.state === 'fetching' && fetch.percent !== undefined) {
              <span class="number">{{
                'studio.link.percent' | translate: { percent: fetch.percent }
              }}</span>
            }
          </p>
        }
        @if (fetch.state === 'done') {
          <button type="button" class="button use" (click)="use(fetch)">
            {{ 'studio.link.use' | translate }}
          </button>
        } @else {
          <button type="button" class="button quiet stop" (click)="drop(fetch.id)">
            {{ (fetch.state === 'failed' ? 'studio.link.remove' : 'studio.link.stop') | translate }}
          </button>
        }
      </div>
    }
    @if (following()) {
      @if (lost(); as key) {
        <p class="banner error" role="alert">
          <app-icon name="offline" /><span
            >{{ 'studio.link.lost' | translate }} {{ key | translate }}</span
          >
        </p>
      }
      <p class="small soft">{{ 'studio.link.goesOn' | translate }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      min-width: 0;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .url {
      width: 100%;
    }
    .as label {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--size-target);
    }
    .as input {
      width: 1.5rem;
      height: 1.5rem;
      accent-color: var(--color-accent);
    }
    .ends label {
      flex: 1 1 7rem;
    }
    .ends .input {
      width: 100%;
      min-width: 0;
    }
    .fetched {
      padding: var(--space-2);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
    }
    progress {
      width: 100%;
      accent-color: var(--color-accent);
    }
  `,
})
export class StudioLink {
  /** The block's file now, or empty. */
  readonly file = input.required<string>();
  /** A file that is among the host's own now, for the block. */
  readonly fetched = output<MediaFile>();

  private readonly links = inject(LinkFetches);
  private readonly language = inject(TranslateService).currentLang;
  private static made = 0;
  protected readonly choices = CHOICES;
  protected readonly states = STATES;
  /** Each block's choice is a group of its own. */
  protected readonly name = `link-as-${StudioLink.made++}`;

  protected readonly url = signal('');
  protected readonly what = signal<'sound' | 'video'>('sound');
  /** The seconds that fit, after a link that was too long. */
  protected readonly max = signal<number | null>(null);
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly refusal = signal<string | null>(null);
  protected readonly off = computed(() => this.links.off());
  private readonly sending = signal(false);
  /** The fetch that was started here, and the block's file then. */
  private readonly mine = signal<{ id: string; before: string } | null>(null);
  /** Others that were under way while this block had no file: from before the page was left. */
  private readonly seen = signal<ReadonlySet<string>>(new Set());

  private readonly own = computed(() =>
    this.links.list()?.find(({ id }) => id === this.mine()?.id),
  );
  protected readonly shown = computed(() => {
    const own = this.own();
    const others = this.file()
      ? []
      : (this.links.list() ?? []).filter(
          (fetch) =>
            !this.links.claimed().has(fetch.id) && (underWay(fetch) || this.seen().has(fetch.id)),
        );
    return own ? [own, ...others] : others;
  });
  protected readonly following = computed(() => this.shown().some(underWay));
  protected readonly busy = computed(() => {
    const own = this.own();
    return this.sending() || (!!own && underWay(own));
  });
  protected readonly lost = computed(() =>
    this.links.lost() ? toProblem(this.links.lost()).key : null,
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.links.watch(destroyRef);
    destroyRef.onDestroy(() => {
      const mine = this.mine();
      if (mine) {
        this.links.claim(mine.id, false);
      }
    });
    effect(() => {
      const found = this.shown().filter((fetch) => underWay(fetch) && fetch.id !== this.mine()?.id);
      untracked(() => {
        if (found.some(({ id }) => !this.seen().has(id))) {
          this.seen.set(new Set([...this.seen(), ...found.map(({ id }) => id)]));
        }
      });
    });
    effect(() => {
      const own = this.own();
      untracked(() => {
        if (!own) {
          return;
        }
        if (own.state === 'failed' && own.code === 'link_too_long' && own.max !== undefined) {
          // The form says it from here on, with the piece to choose.
          this.offerPiece(own.max);
          this.drop(own.id);
        } else if (own.state === 'done' && this.file() === this.mine()!.before) {
          this.use(own);
        }
      });
    });
  }

  protected write(url: string): void {
    // A piece belongs to the video that was too long.
    this.url.set(url);
    this.max.set(null);
    this.refusal.set(null);
  }

  protected send(event: Event): void {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    const body = this.body();
    if (!body) {
      return;
    }
    this.refusal.set(null);
    this.sending.set(true);
    const before = this.file();
    const earlier = this.mine();
    if (earlier) {
      // A failed one has had its say.
      this.drop(earlier.id);
    }
    this.links.start(body).subscribe({
      next: (fetch) => {
        this.sending.set(false);
        this.mine.set({ id: fetch.id, before });
        this.links.claim(fetch.id, true);
        this.links.add(fetch);
      },
      error: (error: unknown) => {
        this.sending.set(false);
        this.refused(error);
      },
    });
  }

  protected use(fetch: LinkFetch): void {
    if (fetch.file) {
      this.fetched.emit(fetch.file);
      this.drop(fetch.id);
    }
  }

  protected drop(id: string): void {
    const gone = () => {
      if (this.mine()?.id === id) {
        this.mine.set(null);
      }
      this.links.claim(id, false);
      this.links.removed(id);
    };
    this.links.remove(id).subscribe({
      next: gone,
      error: (error: unknown) => {
        const { code, key } = toProblem(error);
        if (code === 'not_found') {
          gone();
        } else {
          this.refusal.set(key);
        }
      },
    });
  }

  protected title(fetch: LinkFetch): string {
    return fetch.title ?? ((fetch.id === this.mine()?.id && this.url()) || 'YouTube');
  }

  protected failedKey({ code }: LinkFetch): string {
    return FAILED[code ?? ''] ?? 'studio.link.failed.other';
  }

  protected time(seconds: number): string {
    return formatTime(seconds, this.language() ?? 'en');
  }

  /** What to ask for, or null after saying what is missing. */
  private body(): LinkRequest | null {
    const url = this.url().trim();
    if (!url) {
      this.refusal.set('studio.link.missing');
      return null;
    }
    const body: LinkRequest = { url, as: this.what() };
    if (this.max() === null) {
      return body;
    }
    const from = parseTime(this.from());
    const to = parseTime(this.to());
    if (from === null || to === null || from >= to) {
      this.refusal.set('studio.link.badPiece');
      return null;
    }
    return { ...body, from, to };
  }

  private offerPiece(max: number): void {
    if (this.max() === null) {
      this.from.set(this.time(0));
      this.to.set(this.time(max));
    }
    this.max.set(max);
  }

  private refused(error: unknown): void {
    const code = (error as { error?: { code?: string } } | null)?.error?.code;
    const problem = toProblem(error);
    if (code === 'too_many_links') {
      this.refusal.set('studio.link.tooMany');
    } else if (code === 'not_found') {
      this.links.off.set(true);
    } else if (code && FAILED[code]) {
      this.refusal.set(FAILED[code]);
    } else if (problem.fields.some(({ pointer }) => pointer === '/url')) {
      this.refusal.set('studio.link.badUrl');
    } else if (problem.fields.some(({ pointer }) => pointer === '/from' || pointer === '/to')) {
      this.refusal.set('studio.link.badPiece');
    } else {
      this.refusal.set(problem.key);
      if (problem.outcomeUnknown) {
        // It may have begun; then the list has it.
        this.links.refresh();
      }
    }
  }
}
