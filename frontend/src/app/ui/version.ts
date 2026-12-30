import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Which version runs, small and quiet at the end of a page. It takes no room: it lies in the padding
 * under what is above it, so nothing moves when the server's answer comes. Without one, nothing is
 * seen.
 */
@Component({
  selector: 'app-version',
  imports: [TranslatePipe],
  template: `
    @if (version(); as version) {
      <p>{{ 'app.title' | translate }} {{ version }}</p>
    }
  `,
  styles: `
    :host {
      position: relative;
      height: 0;
      margin-top: calc(-1 * var(--space-5));
    }
    p {
      position: absolute;
      top: var(--space-2);
      width: 100%;
      color: var(--color-ink-soft);
      font-size: var(--text-small);
      text-align: center;
      overflow-wrap: anywhere;
    }
  `,
})
export class AppVersion {
  readonly version = input<string>();
}
