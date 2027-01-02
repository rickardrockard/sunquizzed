import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { countryName } from '../game/media/country-name';
import { isFlag } from '../game/media/media';
import { MediaImage } from '../game/media/media-image';
import { ScaleThing } from './scale';

/** What a thing is: its text, or its picture with a name for those who do not see it. */
@Component({
  selector: 'app-thing-name',
  imports: [MediaImage, TranslatePipe],
  host: { '[class.named]': '!!picture().country' },
  template: `
    @if (thing().file; as file) {
      <app-media-image
        [class.flag]="flag()"
        [file]="file"
        [width]="thing().width"
        [height]="thing().height"
        [boxed]="true"
        [silent]="true"
      />
      @if (picture().country; as country) {
        <span class="country" aria-hidden="true">{{ country }}</span>
      }
      <span class="visually-hidden">{{ picture().key | translate: picture() }}</span>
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
    /* 3:2 */
    app-media-image.flag {
      width: 3.375em;
    }
    /* A flag's country, once closed, beside it: no higher, where there is room. */
    :host(.named) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      column-gap: 0.4em;
    }
    :host(.named) app-media-image {
      flex: none;
    }
    .country {
      flex: 1 1 6em;
      min-width: 0;
      overflow-wrap: break-word;
      hyphens: auto;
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

  private readonly language = inject(TranslateService).currentLang;
  protected readonly flag = computed(() => isFlag(this.thing()));
  protected readonly picture = computed(() =>
    pictureName(this.thing(), this.number(), this.language() ?? 'en'),
  );
}

/** What a pictured thing is called: a flag by its country only once that is told. */
export function pictureName(thing: ScaleThing, number: number, language: string) {
  if (!isFlag(thing)) {
    return { key: 'scale.picture', number, country: '' };
  }
  const country = thing.country ? countryName(thing.country, language) : '';
  return { key: country ? 'scale.flagOf' : 'scale.flag', number, country };
}
