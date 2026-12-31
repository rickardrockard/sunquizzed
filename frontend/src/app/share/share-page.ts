import { Component, computed, input } from '@angular/core';
import { SharePlayer } from './share-player';

/** `/q/{id}`: a quiz that someone has shared, played alone. */
@Component({
  selector: 'app-share-page',
  imports: [SharePlayer],
  template: `
    <!-- Another link gets a player of its own: nothing followed carries over. -->
    @for (id of ids(); track id) {
      <app-share-player [shareId]="id" />
    }
  `,
})
export class SharePage {
  readonly shareId = input.required<string>();
  protected readonly ids = computed(() => [this.shareId()]);
}
