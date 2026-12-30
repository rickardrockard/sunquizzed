import { Component, DestroyRef, ElementRef, afterNextRender, inject } from '@angular/core';
import { LanguageChoice } from './language-choice';
import { keyDistance, scrollerOf } from './scroll';
import { InfoApi } from '../info/info-api';
import { AppVersion } from './version';

/** How far an arrow key scrolls. */
const LINE = 40;

/** What is shown at the top, and how far below the edge of the view it starts. */
interface Place {
  scroller: HTMLElement;
  element: Element;
  offset: number;
}

/** The first element that starts in sight, or the innermost one that reaches into it. */
function atTop(root: Element, top: number): Element {
  let element = root;
  do {
    const next = [...element.children].find(
      (child) => child.getBoundingClientRect().bottom > top + 1,
    );
    if (!next) {
      break;
    }
    element = next;
  } while (element.getBoundingClientRect().top < top);
  return element;
}

function overflows(bar: Element | null): boolean {
  return !!bar && bar.scrollHeight > bar.clientHeight;
}

/**
 * A page with a bar at the top, the content, and a bar at the bottom that holds the status. What is
 * marked `shellTop`, `shellStatus` or `shellFoot` goes to those places, the rest into `<main>`.
 *
 * The status region is always in the page, so that screen readers announce what appears in it. The
 * bar is only seen while the status says something or `shellFoot` holds something to show.
 *
 * The content scrolls inside the page. The keys and the wheel that would scroll a document are
 * passed on to it from where the browser would do nothing with them. Which box scrolls depends on
 * the size of the window; the place in the page is kept when that changes, as with zoom.
 */
@Component({
  selector: 'app-shell',
  imports: [AppVersion, LanguageChoice],
  template: `
    <div class="body">
      <header class="topbar">
        <div>
          <ng-content select="[shellTop]" />
          <app-language-choice class="push-end" />
        </div>
      </header>
      <div class="content">
        <main class="page">
          <ng-content />
          <app-version [version]="info.hasValue() ? info.value().version : undefined" />
        </main>
      </div>
    </div>
    <footer class="foot">
      <div>
        <span class="status" role="status"><ng-content select="[shellStatus]" /></span>
        <ng-content select="[shellFoot]" />
      </div>
    </footer>
  `,
  host: {
    class: 'shell',
    '(document:keydown)': 'scrollByKey($event)',
    '(wheel)': 'scrollByWheel($event)',
    '(window:resize)': 'keepPlace()',
  },
})
export class Shell {
  /** Asked for anew by each page, so that an update is seen without loading the app again. */
  protected readonly info = inject(InfoApi).appInfo();
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  /** Null at the top of the page. */
  private place: Place | null = null;

  constructor() {
    const host = this.host;
    const destroyRef = inject(DestroyRef);

    // Scrolling does not bubble. What a box that no longer scrolls does is of no interest.
    const scrolled = (event: Event) => {
      if (event.target === scrollerOf(host)) {
        this.keepPlace();
      }
    };
    host.addEventListener('scroll', scrolled, { capture: true, passive: true });
    destroyRef.onDestroy(() => host.removeEventListener('scroll', scrolled, { capture: true }));

    // The bar at the bottom takes room from the content when it appears or grows. A focused
    // control that was in sight and no longer is, is scrolled back. Whatever the user has scrolled
    // away from stays where it is.
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const body = host.querySelector<HTMLElement>('.body')!;
      let height = body.clientHeight;
      const observer = new ResizeObserver(() => {
        const lost = height - body.clientHeight;
        height = body.clientHeight;
        const active = document.activeElement;
        if (lost <= 0 || !active || !body.contains(active)) {
          return;
        }
        const view = scrollerOf(host).getBoundingClientRect();
        const box = active.getBoundingClientRect();
        const wasSeen = box.top >= view.top - 1 && box.bottom <= view.bottom + lost + 1;
        if (wasSeen && box.bottom > view.bottom) {
          active.scrollIntoView({ block: 'nearest' });
        }
      });
      observer.observe(body);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  /**
   * Notes where the page is. When another box has taken over the scrolling, it starts at its top:
   * then it is first scrolled to where the page was.
   */
  protected keepPlace(): void {
    const scroller = scrollerOf(this.host);
    const top = () => scroller.getBoundingClientRect().top;
    const last = this.place;
    if (last && last.scroller !== scroller && last.element.isConnected) {
      scroller.scrollTop += last.element.getBoundingClientRect().top - top() - last.offset;
    }
    if (scroller.scrollTop <= 0) {
      this.place = null;
      return;
    }
    const element = atTop(this.host.querySelector('main')!, top());
    this.place = { scroller, element, offset: element.getBoundingClientRect().top - top() };
  }

  /**
   * With nothing focused, or a control in a bar, the browser would scroll the document, which never
   * has anything to scroll here.
   */
  protected scrollByKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    const scroller = scrollerOf(this.host);
    const nothing = target === document.body || target === document.documentElement;
    if (
      scroller.contains(target) ||
      // A bar with more in it than it shows scrolls itself.
      overflows(target.closest('.foot')) ||
      (!nothing && (!this.host.contains(target) || target.matches('input, select, textarea'))) ||
      // Space presses the button that has the focus.
      (!nothing && event.key === ' ')
    ) {
      return;
    }
    const top = keyDistance(event, scroller);
    if (top !== null) {
      event.preventDefault();
      scroller.scrollBy({ top });
    }
  }

  /** The wheel over a bar that has nothing of its own to scroll. */
  protected scrollByWheel(event: WheelEvent): void {
    const target = event.target as Element;
    const scroller = scrollerOf(this.host);
    if (event.ctrlKey || scroller.contains(target) || overflows(target.closest('.foot'))) {
      return;
    }
    // Some browsers count lines rather than pixels.
    scroller.scrollBy({ top: event.deltaY * (event.deltaMode === 1 ? LINE : 1) });
  }
}
