import { Component, computed, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { HelpDialog } from './help-dialog';
import { Topic, helpTexts } from './help-texts';
import { useHelpTexts } from './texts';

/** The question mark beside a choice. */
@Component({
  selector: 'app-help',
  imports: [HelpDialog, Icon, TranslatePipe],
  template: `
    <button
      type="button"
      class="button quiet square"
      aria-haspopup="dialog"
      [attr.aria-label]="
        title() ? ('help.name' | translate: { title: title() }) : ('help.plain' | translate)
      "
      (click)="open.set(true)"
    >
      <app-icon name="help" />
    </button>
    @if (open()) {
      <app-help-dialog [topic]="topic()" (closed)="open.set(false)" />
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
  `,
})
export class Help {
  readonly topic = input.required<Topic>();

  protected readonly open = signal(false);
  private readonly texts = helpTexts();
  protected readonly title = computed(() =>
    this.texts.hasValue() ? this.texts.value()[this.topic()].title : undefined,
  );

  constructor() {
    useHelpTexts();
  }
}
