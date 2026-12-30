import { Component, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { PLAYBACKS } from '../quiz-api';

/** Where the sound and video of a quiz play. */
@Component({
  selector: 'app-playback-choice',
  imports: [FormField, TranslatePipe],
  template: `
    <fieldset>
      <legend class="visually-hidden">{{ 'editor.playbackHeading' | translate }}</legend>
      @for (choice of choices; track choice) {
        <label class="check">
          <input type="radio" [value]="choice" [formField]="field()" />
          <span>{{ 'editor.playback.' + choice | translate }}</span>
        </label>
      }
    </fieldset>
  `,
  styles: `
    fieldset {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      min-width: 0;
      margin: 0;
      border: 0;
      padding: 0;
    }
  `,
})
export class PlaybackChoice {
  readonly field = input.required<FieldTree<string>>();
  protected readonly choices = PLAYBACKS;
}
