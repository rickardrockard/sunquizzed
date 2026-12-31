import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Dialog } from '../ui/dialog';
import { framed } from '../ui/framed';
import { Icon } from '../ui/icon';
import { HelpBody } from './help-body';
import { Topic, helpTexts } from './help-texts';

let dialogs = 0;
import { useHelpTexts } from './texts';

/** A help text over the page: nothing on it moves, and what has been typed stays. */
@Component({
  selector: 'app-help-dialog',
  imports: [Dialog, HelpBody, Icon, TranslatePipe],
  template: `
    <app-dialog #dialog [labelledBy]="heading" [top]="true" (closed)="closed.emit()">
      <h2 [id]="heading" tabindex="-1" data-first-focus>
        {{ text()?.title ?? ('help.plain' | translate) }}
      </h2>
      @if (text(); as text) {
        <app-help-body [text]="text" />
      } @else if (texts.error()) {
        <div class="banner error" role="alert">
          <app-icon name="alert" />
          <div class="stack tight">
            <p>{{ 'help.failed' | translate }}</p>
            <button type="button" class="button" (click)="texts.reload()">
              {{ 'errors.retry' | translate }}
            </button>
          </div>
        </div>
      } @else {
        <p class="soft" role="status">{{ 'help.loading' | translate }}</p>
      }
      <!-- What this one place adds: it is there whether or not the text could be fetched. -->
      <ng-content />
      <div class="row end">
        @if (!framed) {
          <a class="button quiet" [href]="'/manual#' + topic()" target="_blank">
            {{ 'help.more' | translate }}
          </a>
        }
        <button type="button" class="button primary" (click)="dialog.close()">
          {{ 'app.close' | translate }}
        </button>
      </div>
    </app-dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class HelpDialog {
  readonly topic = input.required<Topic>();
  readonly closed = output();

  protected readonly framed = framed();
  protected readonly heading = `help-${++dialogs}`;
  protected readonly texts = helpTexts();
  protected readonly text = computed(() =>
    this.texts.hasValue() ? this.texts.value()[this.topic()] : undefined,
  );

  constructor() {
    useHelpTexts();
  }
}
