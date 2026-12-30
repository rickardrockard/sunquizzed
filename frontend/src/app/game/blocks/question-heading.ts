import { NgComponentOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Block } from '../game-state';
import { liveContent } from './registry';

/** The question itself, its text blocks in order, as the page's heading. */
@Component({
  selector: 'app-question-heading',
  imports: [NgComponentOutlet, TranslatePipe],
  template: `
    <h1 tabindex="-1">
      @for (part of parts(); track $index) {
        @if (part.component) {
          <ng-container *ngComponentOutlet="part.component; inputs: { value: part.block }" />
        } @else {
          <span class="soft">{{ 'game.partMissing' | translate }}</span>
        }
      }
    </h1>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class QuestionHeading {
  readonly content = input.required<Block[]>();
  protected readonly parts = computed(() =>
    // Files are shown under the heading, by `app-question-media`.
    this.content()
      .filter((block) => block.block !== 'media')
      .map((block) => ({ block, component: liveContent(block.block) })),
  );
}
