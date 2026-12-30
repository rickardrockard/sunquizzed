import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { MediaImage } from '../game/blocks/media-image';
import { ScaleThing } from './scale';

/** What a thing is: its text, or its picture with a name for those who do not see it. */
@Component({
  selector: 'app-thing-name',
  imports: [MediaImage, TranslatePipe],
  template: `
    @if (thing().file; as file) {
      <app-media-image [file]="file" [width]="thing().width" [height]="thing().height" />
      <span class="visually-hidden">{{ 'scale.picture' | translate: { number: number() } }}</span>
    } @else {
      <span class="words">{{ thing().text }}</span>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    app-media-image {
      width: 3.5em;
      --media-height: 2.25em;
    }
    .words {
      display: -webkit-box;
      overflow: hidden;
      overflow-wrap: anywhere;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
  `,
})
export class ThingName {
  readonly thing = input.required<ScaleThing>();
  /** Which of the things it is, from 1. */
  readonly number = input.required<number>();
}
