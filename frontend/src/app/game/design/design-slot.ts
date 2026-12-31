import {
  Component,
  ComponentRef,
  InjectionToken,
  PendingTasks,
  ViewContainerRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { Design, DesignAnswer, DesignSolution, FixedParts, JudgedParts, Scored } from './design';
import type { DesignButton } from './button';
import type { DesignView } from './design-view';

/**
 * `DesignView` is too large for the first download. A player's page fetches it as soon as it is
 * there, so that no question waits for it.
 */
export const FETCH_DESIGN_VIEW = new InjectionToken('fetch DesignView', {
  factory: () => () => import('./design-view').then((module) => module.DesignView),
});

/** `app-design-view` on a phone, once it is here. Not `@defer`, which weighs more than this. */
@Component({
  selector: 'app-design-slot',
  imports: [Icon, TranslatePipe],
  template: `
    @if (failed()) {
      <!-- A reload keeps the player's place. -->
      <p class="banner error" role="alert">
        <app-icon name="alert" /><span>{{ 'game.partMissing' | translate }}</span>
      </p>
      <button type="button" class="button wide" (click)="reload()">
        {{ 'media.retry' | translate }}
      </button>
    } @else if (!view()) {
      <p class="soft center" role="status">{{ 'start.loading' | translate }}</p>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class DesignSlot {
  readonly design = input.required<Design>();
  readonly answer = input<DesignAnswer | null>(null);
  readonly locked = input(false);
  readonly sent = input(false);
  readonly solution = input<DesignSolution>();
  readonly pending = input(false);
  readonly result = input<Scored>();
  readonly maxPoints = input<number>();
  readonly playback = input<'host' | 'players'>();
  readonly step = input<number>();
  readonly fixed = input<FixedParts>({});
  readonly instant = input(false);
  readonly answered = input<FixedParts>({});
  readonly judged = input<JudgedParts>();
  readonly written = output<string>();
  readonly choose = output<DesignAnswer>();
  readonly button = output<DesignButton | null>();
  readonly entered = output<void>();

  protected readonly failed = signal(false);
  protected readonly view = signal<ComponentRef<DesignView> | null>(null);

  constructor() {
    const container = inject(ViewContainerRef);
    const fetch = inject(FETCH_DESIGN_VIEW);
    void inject(PendingTasks).run(() =>
      fetch().then(
        (component) => {
          const view = container.createComponent(component);
          view.setInput('screen', 'phone');
          view.instance.choose.subscribe((answer) => this.choose.emit(answer));
          view.instance.button.subscribe((button) => this.button.emit(button));
          view.instance.entered.subscribe(() => this.entered.emit());
          view.instance.written.subscribe((ask) => this.written.emit(ask));
          this.set(view);
          this.view.set(view);
        },
        () => this.failed.set(true),
      ),
    );
    effect(() => {
      const view = this.view();
      if (view) {
        this.set(view);
      }
    });
  }

  private set(view: ComponentRef<DesignView>): void {
    view.setInput('design', this.design());
    view.setInput('answer', this.answer());
    view.setInput('locked', this.locked());
    view.setInput('sent', this.sent());
    view.setInput('solution', this.solution());
    view.setInput('pending', this.pending());
    view.setInput('result', this.result());
    view.setInput('maxPoints', this.maxPoints());
    view.setInput('playback', this.playback());
    view.setInput('step', this.step());
    view.setInput('fixed', this.fixed());
    view.setInput('instant', this.instant());
    view.setInput('answered', this.answered());
    view.setInput('judged', this.judged());
  }

  protected reload(): void {
    location.reload();
  }
}
