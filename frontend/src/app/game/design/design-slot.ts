import {
  Component,
  ComponentRef,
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
import { Design, DesignAnswer } from './design';
import type { DesignView } from './design-view';

/**
 * `DesignView` is too large for the first download. A player's page fetches it as soon as it is
 * there, so that no question waits for it.
 */
export const fetchDesignView = () => import('./design-view').then((module) => module.DesignView);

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
  readonly solution = input<DesignAnswer>();
  readonly choose = output<DesignAnswer>();

  protected readonly failed = signal(false);
  private readonly view = signal<ComponentRef<DesignView> | null>(null);

  constructor() {
    const container = inject(ViewContainerRef);
    void inject(PendingTasks).run(() =>
      fetchDesignView().then(
        (component) => {
          const view = container.createComponent(component);
          view.setInput('screen', 'phone');
          view.instance.choose.subscribe((answer) => this.choose.emit(answer));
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
  }

  protected reload(): void {
    location.reload();
  }
}
