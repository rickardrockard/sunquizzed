import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { Block } from './model';

/** The blocks there are to add. A new kind needs an entry here. */
/** What the menu offers: the kinds of blocks, with sound and video by themselves. */
export type Added = Block['block'] | 'flag' | 'playable';

/** `pageAbout` is said on an info page, where nothing is asked or chosen. */
const ENTRIES: {
  block: Added;
  icon: string;
  name: string;
  about: string;
  pageAbout?: string;
}[] = [
  {
    block: 'text',
    icon: 'text',
    name: 'studio.addText',
    about: 'studio.menu.text',
    pageAbout: 'studio.page.menuText',
  },
  {
    block: 'media',
    icon: 'image',
    name: 'studio.addPicture',
    about: 'studio.menu.picture',
    pageAbout: 'studio.page.menuPicture',
  },
  { block: 'flag', icon: 'flag', name: 'studio.addFlag', about: 'studio.menu.flag' },
  {
    block: 'playable',
    icon: 'note',
    name: 'studio.addPlayable',
    about: 'studio.menu.playable',
  },
  { block: 'map', icon: 'map', name: 'studio.addMap', about: 'studio.menu.map' },
  { block: 'field', icon: 'field', name: 'studio.addField', about: 'studio.menu.field' },
  { block: 'scale', icon: 'scale', name: 'studio.addScale', about: 'studio.menu.scale' },
];

/** The blocks that are there to be answered with. */
const ANSWERS: Added[] = ['field', 'scale'];

/**
 * The button "Add" of an area, with its menu of blocks. The menu opens under the button, over what
 * follows, so that nothing moves.
 */
@Component({
  selector: 'app-block-menu',
  imports: [Icon, TranslatePipe],
  template: `
    <button
      type="button"
      class="button add"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-disabled]="disabled()"
      (click)="toggle()"
    >
      <app-icon name="plus" />{{ label() | translate }}
    </button>
    @if (open()) {
      <div
        role="menu"
        tabindex="-1"
        [attr.aria-label]="label() | translate"
        (keydown)="key($event)"
      >
        @for (entry of entries(); track entry.block) {
          <button type="button" role="menuitem" tabindex="-1" (click)="choose(entry.block)">
            <app-icon [name]="entry.icon" />
            <span>
              <strong>{{ entry.name | translate }}</strong>
              <span class="small soft">{{
                (page() && entry.pageAbout ? entry.pageAbout : entry.about) | translate
              }}</span>
            </span>
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    [role='menu'] {
      position: absolute;
      z-index: 5;
      top: calc(100% + var(--space-1));
      left: 0;
      width: min(18rem, calc(100vw - 4rem));
      padding: var(--space-1);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      box-shadow: var(--shadow-raised);
    }
    [role='menuitem'] {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      width: 100%;
      min-height: var(--size-target);
      padding: var(--space-2);
      border: 0;
      border-radius: var(--radius-small);
      background: transparent;
      color: var(--color-ink);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    [role='menuitem']:hover,
    [role='menuitem']:focus-visible {
      background: var(--color-accent-wash);
    }
    [role='menuitem'] > app-icon {
      flex: none;
      color: var(--color-accent);
    }
    [role='menuitem'] span span {
      display: block;
    }
  `,
  host: {
    '(focusout)': 'left($event)',
    '(document:pointerdown)': 'outside($event)',
  },
})
export class BlockMenu {
  readonly label = input('studio.add');
  readonly disabled = input(false);
  /** A block there cannot be two of, which the area has already. */
  readonly has = input<Block['block'] | null>(null);
  /** The question has all the sounds and videos that it can hold. */
  readonly noPlayable = input(false);
  /** On an info page, where there is nothing to answer with. */
  readonly page = input(false);
  readonly chosen = output<Added>();

  protected readonly entries = computed(() =>
    ENTRIES.filter(
      (each) =>
        each.block !== this.has() &&
        !(this.noPlayable() && each.block === 'playable') &&
        !(this.page() && ANSWERS.includes(each.block)),
    ),
  );
  protected readonly open = signal(false);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  protected toggle(): void {
    if (this.disabled()) {
      return;
    }
    this.open.update((open) => !open);
    if (this.open()) {
      afterNextRender(
        () => {
          this.host.querySelector('[role=menu]')?.scrollIntoView?.({ block: 'nearest' });
          this.items()[0]?.focus({ preventScroll: true });
        },
        { injector: this.injector },
      );
    }
  }

  protected choose(block: Added): void {
    this.open.set(false);
    this.chosen.emit(block);
  }

  protected key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.open.set(false);
      this.host.querySelector<HTMLElement>('.add')?.focus();
      return;
    }
    const items = this.items();
    const at = items.indexOf(event.target as HTMLElement);
    const to: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: items.length - 1,
    };
    if (event.key in to) {
      event.preventDefault();
      items[(to[event.key] + items.length) % items.length].focus();
    }
  }

  protected left(event: FocusEvent): void {
    // Safari does not focus a pressed button: then there is no next, and a press outside closes.
    if (event.relatedTarget && !this.host.contains(event.relatedTarget as Node)) {
      this.open.set(false);
    }
  }

  protected outside(event: Event): void {
    if (!this.host.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  private items(): HTMLElement[] {
    return [...this.host.querySelectorAll<HTMLElement>('[role=menuitem]')];
  }
}
