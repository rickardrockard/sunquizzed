import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Design } from './design/design';
import { DesignSlot } from './design/design-slot';

/**
 * An info page on a phone: what it shows, under a heading that only says what it is. The focus goes
 * there with a new page. It takes the height that is left, in a column that scrolls; how to go on
 * is for the screen around it.
 */
@Component({
  selector: 'app-info-page',
  imports: [DesignSlot, TranslatePipe],
  template: `
    <h1 class="visually-hidden" tabindex="-1">{{ 'game.infoPage' | translate }}</h1>
    <app-design-slot [design]="design()" [playback]="playback()" />
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 0 auto;
      flex-direction: column;
    }
  `,
})
export class InfoPage {
  readonly design = input.required<Design>();
  /** With `players`, sound and video are played here. */
  readonly playback = input<'host' | 'players'>();
}
